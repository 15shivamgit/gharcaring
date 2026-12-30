import "server-only";
import { and, asc, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { adminAuditLog, cmsBlocks, cmsBlockVersions, cmsPages, cmsPageVersions, cmsSettings, mediaAssets, type BlockContent, type CmsPage, type PageContent } from "@/lib/db/schema";
import type { Tx } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { HOME_PAGE, missingLanguages, sectionDef, sectionSchema } from "@/lib/cms/home";
import { sameJson } from "@/lib/cms/json";
import { blockTag, CMS_CONSENT_TAG, CMS_PAGES_TAG, isBlockPage, isPageSlug, pageTag } from "@/lib/cms/tags";
import { canOverridePlaceholders, fixedPage, guardProblems, pageProblems, PARTNER_TERMS, PLACEHOLDER_PROBLEMS, slugProblem } from "@/lib/cms/pages";
import type { TokenValues } from "@/lib/cms/tokens";
import { readTokenValues } from "@/lib/data/token-values";
import type { Locale } from "@/lib/i18n/config";
import { CONSENT_SETTINGS_KEY, nextConsentVersion, parseConsentState, withBump } from "@/lib/legal/consent";
import { serviceSeoProblems, SERVICE_SEO_BLOCK } from "@/lib/cms/service-seo";
import { blockDraftInput, serviceSeoData, type ServiceSeoData, legalReviewInput, newPageInput, pageDraftInput, publishNote, schedulePageInput, uuid } from "@/lib/validation/cms";
import { todayIST } from "@/lib/utils/dates";
import { writeAudit } from "./audit";

/*
 * CMS drafts, publishing and versions (AC-T09, 09 §7.3).
 * - Saving a draft (`cms.edit`) never changes the live site. It carries the `updatedAt` the
 *   editor loaded; if someone saved in between it is refused with CONTENT_CHANGED.
 * - Publishing (`cms.publish`) copies draft → published for one page's blocks (or one content
 *   page), adds a version row per item and an audit row, and answers the one cache tag the
 *   caller expires (expireTags in the Server Action), so other pages stay cached.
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

/** Home page blocks (AC-T10) must be a known section with data of its shape. */
function checkSection(page: string, type: string, data: Record<string, unknown>) {
  if (page !== HOME_PAGE) {
    // A service page's search texts and share image (P8-T07) have a fixed shape.
    if (type === SERVICE_SEO_BLOCK) parse(serviceSeoData, data);
    return;
  }
  const def = sectionDef(type);
  if (!def) throw new AppError("VALIDATION", `type: unknown home section ${type}`);
  parse(sectionSchema(def), data);
}

/**
 * Before a publish (09 §7.2): on the home page every text in both languages (or neither), on a
 * service page each SEO pair (P8-T07); and a chosen image with alt text in both languages.
 * Answers the problems as `type.field`.
 */
async function publishProblems(all: { type: string; draft: BlockContent }[], page: string): Promise<string[]> {
  // Other blocks on a service page are free-form (AC-T09) and aren't checked.
  const rows = page === HOME_PAGE ? all : all.filter((row) => row.type === SERVICE_SEO_BLOCK);
  const problems =
    page === HOME_PAGE
      ? rows.flatMap((row) => missingLanguages(sectionDef(row.type)!, row.draft.data).map((field) => `${row.type}.${field}`))
      : rows.flatMap((row) => serviceSeoProblems(row.draft.data as ServiceSeoData).map((field) => `${row.type}.${field}`));
  const images = rows.filter((row) => typeof row.draft.data.imageId === "string" && row.draft.data.imageId);
  if (images.length) {
    const ids = images.map((row) => row.draft.data.imageId as string);
    const found = await requireDb().select({ id: mediaAssets.fileId, altEn: mediaAssets.altEn, altHi: mediaAssets.altHi }).from(mediaAssets).where(inArray(mediaAssets.fileId, ids));
    for (const row of images) {
      const asset = found.find((m) => m.id === row.draft.data.imageId);
      if (!asset || !asset.altEn.trim() || !asset.altHi.trim()) problems.push(`${row.type}.image`);
    }
  }
  return problems;
}

export async function saveBlockDraft(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedDraft> {
  can(actor, "cms.edit");
  const { page, type, content, loaded } = parse(blockDraftInput, input);
  checkSection(page, type, content.data);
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

/** What was published and the cache tag to expire (`also`: more tags, e.g. the page list or consent). */
export type Published = { count: number; tag: string; also?: string[] };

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
      const problems = await publishProblems(rows, page);
      if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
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
  const fixed = fixedPage(slug);
  if (fixed && type !== fixed.type) throw new AppError("VALIDATION", "type: a fixed page keeps its type");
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
        if (!row && !fixed && slugProblem(slug)) throw new AppError("SLUG_TAKEN");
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

/** A legal page published with "Requires users to re-accept": the new consent version. */
async function bumpConsent(tx: Tx, slug: string, by: string, now: Date) {
  const [current] = await tx.select({ value: cmsSettings.value }).from(cmsSettings).where(eq(cmsSettings.key, CONSENT_SETTINGS_KEY)).for("update");
  const state = parseConsentState(current?.value);
  const value = withBump(state, { version: nextConsentVersion(state, now), slug, partnersOnly: slug === PARTNER_TERMS });
  await tx.insert(cmsSettings).values({ key: CONSENT_SETTINGS_KEY, value, updatedBy: by, updatedAt: now }).onDuplicateKeyUpdate({ set: { value, updatedBy: by, updatedAt: now } });
}

/** Everything that keeps a draft from being published: the §7.2 checks and the placeholder guard (§7.8). */
const allProblems = (c: PageContent, values: Record<Locale, TokenValues>) => [...pageProblems(c), ...guardProblems(c, values)];
const isPlaceholderProblem = (p: string) => (PLACEHOLDER_PROBLEMS as readonly string[]).includes(p);

/**
 * Copies a locked page's draft to published (09 §7.3): checked first (placeholders may be let
 * through with `override`), a version row, the schedule cleared, and the re-consent bump when
 * asked. Answers the cache tags to expire.
 */
async function publishPageRow(
  tx: Tx,
  row: CmsPage,
  by: string,
  now: Date,
  note: string | null,
  reconsent: boolean,
  values: Record<Locale, TokenValues>,
  override = false,
): Promise<string[]> {
  const problems = allProblems(row.draft, values).filter((p) => !(override && isPlaceholderProblem(p)));
  if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
  await tx
    .update(cmsPages)
    .set({ published: row.draft, status: "published", publishedAt: now, updatedAt: now, publishAt: null, scheduledBy: null, scheduledNote: null, requiresReconsent: reconsent })
    .where(eq(cmsPages.id, row.id));
  await tx.insert(cmsPageVersions).values({ id: uuidv7(), pageId: row.id, data: row.draft, publishedBy: by, publishedAt: now, note, reconsent });
  const tags = [pageTag(row.slug)];
  if (!fixedPage(row.slug)) tags.push(CMS_PAGES_TAG);
  if (reconsent) {
    await bumpConsent(tx, row.slug, by, now);
    tags.push(CMS_CONSENT_TAG);
  }
  return tags;
}

const asPublished = (tags: string[]): Published => (tags.length > 1 ? { count: 1, tag: tags[0]!, also: tags.slice(1) } : { count: 1, tag: tags[0]! });

/**
 * Publishes a content page's draft (nothing to do when it is already live). `reconsent` (legal
 * pages only) asks every customer — or every partner, for the partner terms — to accept again.
 */
export async function publishPage(
  actor: Actor,
  slug: unknown,
  note?: unknown,
  { now = new Date(), reconsent = false, override = false }: { now?: Date; reconsent?: unknown; override?: unknown } = {},
): Promise<Published> {
  can(actor, "cms.publish");
  if (!isPageSlug(slug)) throw new AppError("NOT_FOUND");
  const text = parse(publishNote, note) || null;
  const again = reconsent === true;
  const anyway = override === true;
  if (anyway && !canOverridePlaceholders(actor)) throw new AppError("FORBIDDEN");
  const values = await readTokenValues();
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select().from(cmsPages).where(eq(cmsPages.slug, slug)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (again && row.type !== "legal") throw new AppError("VALIDATION", "reconsent");
      if (row.status !== "draft") return { count: 0, tag: pageTag(slug) };
      const overridden = anyway && guardProblems(row.draft, values).some(isPlaceholderProblem);
      const tags = await publishPageRow(tx, row, actor.userId, now, text, again, values, anyway);
      await writeAudit(tx, actor, {
        action: "cms.publish",
        targetTable: "cms_pages",
        targetId: row.id,
        payload: { slug, note: text, reconsent: again, ...(overridden ? { override: true } : {}) },
      });
      return asPublished(tags);
    }),
  );
}

/**
 * A new custom page (AC-T11): its slug must not be a fixed page, an app route or another page
 * (SLUG_TAKEN). Starts as a draft with the English title only.
 */
export async function createPage(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ slug: string }> {
  can(actor, "cms.edit");
  const { slug, type, titleEn } = parse(newPageInput, input);
  if (slugProblem(slug) === "taken") throw new AppError("SLUG_TAKEN");
  try {
    await requireDb()
      .insert(cmsPages)
      .values({ id: uuidv7(), slug, type, draft: { titleEn, titleHi: "", bodyEn: "", bodyHi: "" }, status: "draft", updatedBy: actor.userId, updatedAt: now, createdAt: now });
  } catch (error) {
    if (isDuplicate(error)) throw new AppError("SLUG_TAKEN");
    throw error;
  }
  return { slug };
}

/** The furthest a page may be scheduled ahead. */
const SCHEDULE_MAX_MS = 366 * 24 * 60 * 60 * 1000;

/**
 * "Publish at <time>" (09 §7.2): the cron publishes the draft as it is then, in this staff
 * member's name. The draft must already pass the publish checks; the time is in the future.
 */
export async function schedulePagePublish(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ slug: string; at: Date }> {
  can(actor, "cms.publish");
  const { slug, at, note, reconsent } = parse(schedulePageInput, input);
  const when = new Date(at);
  if (when.getTime() <= now.getTime() || when.getTime() - now.getTime() > SCHEDULE_MAX_MS) throw new AppError("VALIDATION", "at");
  const values = await readTokenValues();
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select().from(cmsPages).where(eq(cmsPages.slug, slug)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (reconsent && row.type !== "legal") throw new AppError("VALIDATION", "reconsent");
      const problems = allProblems(row.draft, values);
      if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
      await tx
        .update(cmsPages)
        .set({ publishAt: when, scheduledBy: actor.userId, scheduledNote: note || null, requiresReconsent: reconsent, updatedAt: row.updatedAt })
        .where(eq(cmsPages.id, row.id));
      await writeAudit(tx, actor, { action: "cms.schedule", targetTable: "cms_pages", targetId: row.id, payload: { slug, at: when.toISOString(), note: note || null, reconsent } });
      return { slug, at: when };
    }),
  );
}

/** Cancels a page's scheduled publish (nothing to do when there is none). */
export async function unschedulePagePublish(actor: Actor, slug: unknown): Promise<{ slug: string }> {
  can(actor, "cms.publish");
  if (!isPageSlug(slug)) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select({ id: cmsPages.id, publishAt: cmsPages.publishAt, updatedAt: cmsPages.updatedAt }).from(cmsPages).where(eq(cmsPages.slug, slug)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (!row.publishAt) return { slug };
      await tx.update(cmsPages).set({ publishAt: null, scheduledBy: null, scheduledNote: null, updatedAt: row.updatedAt }).where(eq(cmsPages.id, row.id));
      await writeAudit(tx, actor, { action: "cms.unschedule", targetTable: "cms_pages", targetId: row.id, payload: { slug } });
      return { slug };
    }),
  );
}

/** Pages one cron run publishes at most (each in its own transaction). */
const DUE_BATCH = 20;

/**
 * Cron `cms-publish` (AC-T11): publishes the pages whose time has come, in the name of whoever
 * scheduled them, and answers the cache tags to expire. A draft that no longer passes the checks
 * is not published: its schedule is cleared and the audit log says why. Safe to run twice.
 */
export async function publishDuePages({ now = new Date() }: { now?: Date } = {}): Promise<{ published: number; tags: string[] }> {
  const due = await requireDb()
    .select({ id: cmsPages.id })
    .from(cmsPages)
    .where(and(isNotNull(cmsPages.publishAt), lte(cmsPages.publishAt, now)))
    .orderBy(asc(cmsPages.publishAt))
    .limit(DUE_BATCH);
  let published = 0;
  const tags = new Set<string>();
  const values = due.length ? await readTokenValues() : null;
  for (const { id } of due) {
    const done = await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [row] = await tx.select().from(cmsPages).where(eq(cmsPages.id, id)).for("update");
        if (!row?.publishAt || row.publishAt > now) return null;
        const clear = () => tx.update(cmsPages).set({ publishAt: null, scheduledBy: null, scheduledNote: null, updatedAt: row.updatedAt }).where(eq(cmsPages.id, row.id));
        const by = row.scheduledBy;
        // Nobody to publish it as (a time set outside the editor), or nothing changed since the last publish.
        if (!by || (row.status !== "draft" && !row.requiresReconsent)) {
          await clear();
          return null;
        }
        const audit = (action: string, payload: Record<string, unknown>) =>
          tx.insert(adminAuditLog).values({ adminId: by, action, targetTable: "cms_pages", targetId: row.id, payload: { slug: row.slug, scheduled: true, ...payload } });
        const problems = allProblems(row.draft, values!);
        if (problems.length) {
          await clear();
          await audit("cms.schedule_failed", { problems });
          return null;
        }
        const pageTags = await publishPageRow(tx, row, by, now, row.scheduledNote, row.type === "legal" && row.requiresReconsent, values!);
        await audit("cms.publish", { note: row.scheduledNote, reconsent: row.type === "legal" && row.requiresReconsent });
        return pageTags;
      }),
    );
    if (done) {
      published++;
      for (const tag of done) tags.add(tag);
    }
  }
  return { published, tags: [...tags] };
}

/**
 * "Legal reviewed on <date> by <name>" on a published version of a legal page (AC-T24, 09 §7.8).
 * The day may not be in the future (IST); recording it again replaces it. Answers the page's slug.
 */
export async function markLegalReviewed(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ slug: string }> {
  can(actor, "cms.publish");
  const { versionId, name, on } = parse(legalReviewInput, input);
  if (on > todayIST(now)) throw new AppError("VALIDATION", "on");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx
        .select({ id: cmsPageVersions.id, pageId: cmsPageVersions.pageId, slug: cmsPages.slug, type: cmsPages.type })
        .from(cmsPageVersions)
        .innerJoin(cmsPages, eq(cmsPages.id, cmsPageVersions.pageId))
        .where(eq(cmsPageVersions.id, versionId))
        .for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (row.type !== "legal") throw new AppError("VALIDATION", "type");
      await tx.update(cmsPageVersions).set({ reviewedByName: name, reviewedOn: on, reviewedMarkedBy: actor.userId }).where(eq(cmsPageVersions.id, versionId));
      await writeAudit(tx, actor, { action: "cms.legal_review", targetTable: "cms_page_versions", targetId: versionId, payload: { slug: row.slug, name, on } });
      return { slug: row.slug };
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
