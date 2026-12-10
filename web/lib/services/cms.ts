import "server-only";
import { and, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { cmsBlocks, cmsBlockVersions, cmsPages, cmsPageVersions, type BlockContent, type PageContent } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { sameJson } from "@/lib/cms/json";
import { blockTag, isBlockPage, isPageSlug, pageTag } from "@/lib/cms/tags";
import { blockDraftInput, pageDraftInput, publishNote, uuid } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * CMS drafts, publishing and versions (AC-T09, 09 §7.3).
 * - Saving a draft (`cms.edit`) never changes the live site. It carries the `updatedAt` the
 *   editor loaded; if someone saved in between it is refused with CONTENT_CHANGED.
 * - Publishing (`cms.publish`) copies draft → published for one page's blocks (or one content
 *   page), adds a version row per item and an audit row, and answers the one cache tag the
 *   caller expires (updateTag in the Server Action), so other pages stay cached.
 * - Restoring (`cms.edit`) copies a version back into the draft; publish to make it live.
 */

const can = (actor: Actor, permission: "cms.edit" | "cms.publish") => {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
};

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  return r.data;
}

function isDuplicate(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "ER_DUP_ENTRY" || e?.cause?.code === "ER_DUP_ENTRY";
}

/** The row someone else saved since `loaded` (or created while we thought it was new). */
function changedSince(row: { updatedAt: Date } | undefined, loaded: string | null): boolean {
  if (!row) return loaded !== null;
  return loaded === null || row.updatedAt.getTime() !== new Date(loaded).getTime();
}

export type SavedDraft = { id: string; updatedAt: string };

export async function saveBlockDraft(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedDraft> {
  can(actor, "cms.edit");
  const { page, type, content, loaded } = parse(blockDraftInput, input);
  try {
    return await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [row] = await tx
          .select({ id: cmsBlocks.id, updatedAt: cmsBlocks.updatedAt, published: cmsBlocks.published })
          .from(cmsBlocks)
          .where(and(eq(cmsBlocks.page, page), eq(cmsBlocks.type, type)))
          .for("update");
        if (changedSince(row, loaded)) throw new AppError("CONTENT_CHANGED");
        const draft = content as BlockContent;
        if (!row) {
          const id = uuidv7();
          await tx.insert(cmsBlocks).values({ id, page, type, draft, status: "draft", updatedBy: actor.userId, updatedAt: now, createdAt: now });
          return { id, updatedAt: now.toISOString() };
        }
        const status = sameJson(draft, row.published) ? "published" : "draft";
        await tx.update(cmsBlocks).set({ draft, status, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsBlocks.id, row.id));
        return { id: row.id, updatedAt: now.toISOString() };
      }),
    );
  } catch (error) {
    if (isDuplicate(error)) throw new AppError("CONTENT_CHANGED");
    throw error;
  }
}

export type Published = { count: number; tag: string };

/** Publishes every block of `page` with unpublished changes. */
export async function publishBlocks(actor: Actor, page: unknown, note?: unknown, { now = new Date() }: { now?: Date } = {}): Promise<Published> {
  can(actor, "cms.publish");
  if (!isBlockPage(page)) throw new AppError("NOT_FOUND");
  const text = parse(publishNote, note) || null;
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const rows = await tx
        .select({ id: cmsBlocks.id, type: cmsBlocks.type, draft: cmsBlocks.draft })
        .from(cmsBlocks)
        .where(and(eq(cmsBlocks.page, page), eq(cmsBlocks.status, "draft")))
        .for("update");
      for (const row of rows) {
        await tx.update(cmsBlocks).set({ published: row.draft, status: "published", publishedAt: now, updatedAt: now }).where(eq(cmsBlocks.id, row.id));
        await tx.insert(cmsBlockVersions).values({ id: uuidv7(), blockId: row.id, data: row.draft, publishedBy: actor.userId, publishedAt: now, note: text });
      }
      if (rows.length) {
        await writeAudit(tx, actor, { action: "cms.publish", targetTable: "cms_blocks", payload: { page, blocks: rows.map((r) => r.type), note: text } });
      }
      return { count: rows.length, tag: blockTag(page) };
    }),
  );
}

/** Copies a published version of a block back into its draft. Answers the block's page. */
export async function restoreBlockVersion(actor: Actor, versionId: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ page: string }> {
  can(actor, "cms.edit");
  if (!uuid.safeParse(versionId).success) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [version] = await tx.select().from(cmsBlockVersions).where(eq(cmsBlockVersions.id, versionId as string)).limit(1);
      if (!version) throw new AppError("NOT_FOUND");
      const [block] = await tx.select({ page: cmsBlocks.page, published: cmsBlocks.published }).from(cmsBlocks).where(eq(cmsBlocks.id, version.blockId)).for("update");
      const status = sameJson(version.data, block!.published) ? "published" : "draft";
      await tx.update(cmsBlocks).set({ draft: version.data, status, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsBlocks.id, version.blockId));
      await writeAudit(tx, actor, { action: "cms.restore", targetTable: "cms_blocks", targetId: version.blockId, payload: { version: version.id } });
      return { page: block!.page };
    }),
  );
}

export async function savePageDraft(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedDraft> {
  can(actor, "cms.edit");
  const { slug, type, content, loaded } = parse(pageDraftInput, input);
  try {
    return await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [row] = await tx
          .select({ id: cmsPages.id, updatedAt: cmsPages.updatedAt, published: cmsPages.published })
          .from(cmsPages)
          .where(eq(cmsPages.slug, slug))
          .for("update");
        if (changedSince(row, loaded)) throw new AppError("CONTENT_CHANGED");
        const draft = content as PageContent;
        if (!row) {
          const id = uuidv7();
          await tx.insert(cmsPages).values({ id, slug, type, draft, status: "draft", updatedBy: actor.userId, updatedAt: now, createdAt: now });
          return { id, updatedAt: now.toISOString() };
        }
        const status = sameJson(draft, row.published) ? "published" : "draft";
        await tx.update(cmsPages).set({ type, draft, status, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsPages.id, row.id));
        return { id: row.id, updatedAt: now.toISOString() };
      }),
    );
  } catch (error) {
    if (isDuplicate(error)) throw new AppError("CONTENT_CHANGED");
    throw error;
  }
}

/** Publishes a content page's draft (nothing to do when it is already live). */
export async function publishPage(actor: Actor, slug: unknown, note?: unknown, { now = new Date() }: { now?: Date } = {}): Promise<Published> {
  can(actor, "cms.publish");
  if (!isPageSlug(slug)) throw new AppError("NOT_FOUND");
  const text = parse(publishNote, note) || null;
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select({ id: cmsPages.id, status: cmsPages.status, draft: cmsPages.draft }).from(cmsPages).where(eq(cmsPages.slug, slug)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (row.status !== "draft") return { count: 0, tag: pageTag(slug) };
      await tx.update(cmsPages).set({ published: row.draft, status: "published", publishedAt: now, updatedAt: now }).where(eq(cmsPages.id, row.id));
      await tx.insert(cmsPageVersions).values({ id: uuidv7(), pageId: row.id, data: row.draft, publishedBy: actor.userId, publishedAt: now, note: text });
      await writeAudit(tx, actor, { action: "cms.publish", targetTable: "cms_pages", targetId: row.id, payload: { slug, note: text } });
      return { count: 1, tag: pageTag(slug) };
    }),
  );
}

/** Copies a published version of a page back into its draft. Answers the page's slug. */
export async function restorePageVersion(actor: Actor, versionId: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ slug: string }> {
  can(actor, "cms.edit");
  if (!uuid.safeParse(versionId).success) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [version] = await tx.select().from(cmsPageVersions).where(eq(cmsPageVersions.id, versionId as string)).limit(1);
      if (!version) throw new AppError("NOT_FOUND");
      const [page] = await tx.select({ slug: cmsPages.slug, published: cmsPages.published }).from(cmsPages).where(eq(cmsPages.id, version.pageId)).for("update");
      const status = sameJson(version.data, page!.published) ? "published" : "draft";
      await tx.update(cmsPages).set({ draft: version.data, status, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsPages.id, version.pageId));
      await writeAudit(tx, actor, { action: "cms.restore", targetTable: "cms_pages", targetId: version.pageId, payload: { version: version.id } });
      return { slug: page!.slug };
    }),
  );
}
