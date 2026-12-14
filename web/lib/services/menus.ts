import "server-only";
import { eq } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { cmsMenus, type CmsMenu } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { isMenuKey, menuDefault, menuProblems, type MenuContent, type MenuKey } from "@/lib/cms/menus";
import { sameJson } from "@/lib/cms/json";
import { CMS_MENUS_TAG } from "@/lib/cms/tags";
import { readMenuTargets } from "@/lib/data/menus";
import { loadMessages } from "@/lib/i18n/messages";
import { menuInput } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * Header and footer menus (AC-T19, 09 §7.10 "How AC-T19 builds it"). Saving the draft needs
 * `cms.edit`; publishing (which saves what the editor shows, then publishes it) `cms.publish`
 * and passes the broken-link check first. Every call carries the `updatedAt` the editor loaded
 * (CONTENT_CHANGED) and answers the cache tag to expire when the live site changed.
 */

const can = (actor: Actor, permission: "cms.edit" | "cms.publish") => {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
};

function parse(input: unknown) {
  const r = menuInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  return r.data;
}

async function lock(tx: Tx, key: MenuKey, loaded: string | null): Promise<CmsMenu | undefined> {
  const [row] = await tx.select().from(cmsMenus).where(eq(cmsMenus.key, key)).for("update");
  const changed = row ? loaded === null || row.updatedAt.getTime() !== new Date(loaded).getTime() : loaded !== null;
  if (changed) throw new AppError("CONTENT_CHANGED");
  return row;
}

async function write(tx: Tx, actor: Actor, key: MenuKey, row: CmsMenu | undefined, set: { draft: MenuContent; published?: MenuContent; publishedAt?: Date }, now: Date) {
  const values = { ...set, updatedBy: actor.userId, updatedAt: now };
  if (row) await tx.update(cmsMenus).set(values).where(eq(cmsMenus.key, key));
  else await tx.insert(cmsMenus).values({ key, ...values });
}

/** `updatedAt` null: the menu still has no row (the editor sends null back). */
export type SavedMenu = { updatedAt: string | null; tag: string | null };

/** Saves a menu's draft (nothing on the site changes). */
export async function saveMenuDraft(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedMenu> {
  can(actor, "cms.edit");
  const { key, content, loaded } = parse(input);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await lock(tx, key, loaded);
      await write(tx, actor, key, row, { draft: content }, now);
      await writeAudit(tx, actor, { action: "cms.menu_save", targetTable: "cms_menus", targetId: key, payload: { before: row?.draft ?? null, after: content } });
      return { updatedAt: now.toISOString(), tag: null };
    }),
  );
}

/** Saves what the editor shows and publishes it, if every visible item's target works (CONTENT_INCOMPLETE). */
export async function publishMenu(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedMenu> {
  can(actor, "cms.publish");
  const { key, content, loaded } = parse(input);
  const problems = menuProblems(key, content, await readMenuTargets());
  if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await lock(tx, key, loaded);
      const unchanged = row?.published ? sameJson(row.published, content) : false;
      await write(tx, actor, key, row, { draft: content, published: content, publishedAt: unchanged ? row!.publishedAt! : now }, now);
      if (!unchanged) {
        await writeAudit(tx, actor, { action: "cms.menu_publish", targetTable: "cms_menus", targetId: key, payload: { before: row?.published ?? null, after: content } });
      }
      return { updatedAt: now.toISOString(), tag: unchanged ? null : CMS_MENUS_TAG };
    }),
  );
}

/** Puts the published copy back into the draft (never published: the default). */
export async function discardMenuDraft(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedMenu> {
  can(actor, "cms.edit");
  const { key, loaded } = (input ?? {}) as { key?: unknown; loaded?: unknown };
  if (!isMenuKey(key)) throw new AppError("NOT_FOUND");
  if (loaded !== null && typeof loaded !== "string") throw new AppError("VALIDATION", "loaded");
  const fallback = menuDefault(key, await loadMessages("en"), await loadMessages("hi"));
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await lock(tx, key, loaded);
      if (!row) return { updatedAt: null, tag: null };
      const draft = row.published ?? fallback;
      await write(tx, actor, key, row, { draft }, now);
      await writeAudit(tx, actor, { action: "cms.menu_save", targetTable: "cms_menus", targetId: key, payload: { before: row.draft, after: draft, discarded: true } });
      return { updatedAt: now.toISOString(), tag: null };
    }),
  );
}
