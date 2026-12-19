import "server-only";
import { eq, inArray } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { afterCommit, withTxRetry } from "@/lib/db/retry";
import { cmsBlocks, cmsMenus, redirects, type RedirectSource } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { servicePage } from "@/lib/cms/service-seo";
import {
  addRedirect,
  cloneMap,
  diffRedirects,
  isRedirectStatus,
  normalizePath,
  parseRedirectCsv,
  renameServiceInMenu,
  serviceSlugRedirects,
  type CsvProblem,
  type RedirectMap,
  type RedirectStatus,
} from "@/lib/redirects/paths";
import { markRedirectsStale } from "@/lib/redirects/runtime";
import { writeAudit } from "./audit";

/*
 * Redirect manager (AC-T21, 09 §7.11). Every write goes through the whole map (a few hundred rows
 * at most), so chains stay one hop and loops are refused; the rows are locked for the transaction.
 * A save marks this process's proxy copy stale; other processes reload within 60 s.
 */

const canEdit = (actor: Actor) => {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
};

async function lockedMap(tx: Tx): Promise<RedirectMap> {
  const rows = await tx.select({ from: redirects.fromPath, to: redirects.toPath, status: redirects.status }).from(redirects).for("update");
  const map: RedirectMap = new Map();
  for (const r of rows) map.set(r.from, { to: r.to, status: isRedirectStatus(r.status) ? r.status : 301 });
  return map;
}

/** Writes the difference; `source` and `createdBy` go on new rows only. */
async function write(tx: Tx, before: RedirectMap, after: RedirectMap, source: RedirectSource, actor: Actor) {
  const changes = diffRedirects(before, after);
  if (changes.deletes.length) await tx.delete(redirects).where(inArray(redirects.fromPath, changes.deletes));
  for (const u of changes.updates) await tx.update(redirects).set({ toPath: u.to, status: u.status }).where(eq(redirects.fromPath, u.from));
  if (changes.inserts.length) {
    await tx.insert(redirects).values(changes.inserts.map((r) => ({ id: uuidv7(), fromPath: r.from, toPath: r.to, status: r.status, source, createdBy: actor.userId })));
  }
  if (changes.inserts.length || changes.updates.length || changes.deletes.length) afterCommit(async () => markRedirectsStale());
  return changes;
}

function paths(input: unknown): { from: string; to: string; status: RedirectStatus } {
  const i = (input ?? {}) as { from?: unknown; to?: unknown; status?: unknown };
  const from = typeof i.from === "string" ? normalizePath(i.from) : null;
  const to = typeof i.to === "string" ? normalizePath(i.to) : null;
  if (!from || from === "/" || !to) throw new AppError("REDIRECT_PATH");
  if (!isRedirectStatus(i.status)) throw new AppError("VALIDATION", "status");
  if (from === to) throw new AppError("REDIRECT_LOOP");
  return { from, to, status: i.status };
}

/** Adds a redirect (`id` null) or changes one. Returns its id (a changed old address is a new row). */
export async function saveRedirect(actor: Actor, id: string | null, input: unknown): Promise<string> {
  canEdit(actor);
  const { from, to, status } = paths(input);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const before = await lockedMap(tx);
      const after = cloneMap(before);
      let current: { id: string; fromPath: string; toPath: string; status: number } | undefined;
      if (id) {
        [current] = await tx.select().from(redirects).where(eq(redirects.id, id)).limit(1);
        if (!current) throw new AppError("NOT_FOUND");
        if (current.fromPath !== from) after.delete(current.fromPath);
      }
      if ((!current || current.fromPath !== from) && before.has(from)) throw new AppError("REDIRECT_EXISTS");
      if (addRedirect(after, from, to, status) === "loop") throw new AppError("REDIRECT_LOOP");
      const changes = await write(tx, before, after, "manual", actor);
      const [row] = await tx.select({ id: redirects.id }).from(redirects).where(eq(redirects.fromPath, from)).limit(1);
      const savedId = row!.id;
      await writeAudit(tx, actor, {
        action: id ? "redirect.update" : "redirect.create",
        targetTable: "redirects",
        targetId: savedId,
        payload: {
          ...(current ? { before: { from: current.fromPath, to: current.toPath, status: current.status } } : {}),
          after: { from, to: after.get(from)!.to, status },
          rewritten: changes.updates.filter((u) => u.from !== from).map((u) => u.from),
        },
      });
      return savedId;
    }),
  );
}

export async function deleteRedirect(actor: Actor, id: string): Promise<void> {
  canEdit(actor);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select().from(redirects).where(eq(redirects.id, id)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      await tx.delete(redirects).where(eq(redirects.id, id));
      await writeAudit(tx, actor, { action: "redirect.delete", targetTable: "redirects", targetId: id, payload: { before: { from: row.fromPath, to: row.toPath, status: row.status, hits: row.hits } } });
      afterCommit(async () => markRedirectsStale());
    }),
  );
}

export type ImportProblem = { line: number; reason: CsvProblem["reason"] | "loop" };
export type ImportResult = { added: number; updated: number; problems: ImportProblem[] };

/** CSV import: every good row is saved (an existing old address is updated); the rest are listed. */
export async function importRedirects(actor: Actor, text: unknown): Promise<ImportResult> {
  canEdit(actor);
  const parsed = parseRedirectCsv(typeof text === "string" ? text : "");
  if (!parsed) throw new AppError("REDIRECT_TOO_MANY");
  if (parsed.rows.length === 0 && parsed.problems.length === 0) throw new AppError("VALIDATION", "empty");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const before = await lockedMap(tx);
      const after = cloneMap(before);
      const problems: ImportProblem[] = [...parsed.problems];
      for (const row of parsed.rows) {
        if (addRedirect(after, row.from, row.to, row.status) === "loop") problems.push({ line: row.line, reason: "loop" });
      }
      problems.sort((a, b) => a.line - b.line);
      const changes = await write(tx, before, after, "import", actor);
      const result = { added: changes.inserts.length, updated: changes.updates.length, problems };
      await writeAudit(tx, actor, {
        action: "redirect.import",
        targetTable: "redirects",
        payload: { added: changes.inserts.map((r) => r.from), updated: changes.updates.map((r) => r.from), problems },
      });
      return result;
    }),
  );
}

export type SlugMove = { redirects: string[]; seoMoved: boolean; menus: string[] };

/**
 * Inside a service's update (`category.update`): 301s from every old address to the new one, the
 * SEO block and menu items follow. The new addresses are live again, so redirects from them go
 * (a slug renamed back).
 */
export async function moveServiceSlug(tx: Tx, actor: Actor, oldSlug: string, newSlug: string): Promise<SlugMove> {
  const before = await lockedMap(tx);
  const after = cloneMap(before);
  const pairs = serviceSlugRedirects(oldSlug, newSlug);
  for (const { to } of pairs) after.delete(to);
  for (const { from, to } of pairs) {
    if (addRedirect(after, from, to, 301) === "loop") throw new AppError("REDIRECT_LOOP");
  }
  await write(tx, before, after, "auto", actor);

  // The SEO block moves unless the new slug already has one (left as it is).
  const [taken] = await tx
    .select({ id: cmsBlocks.id })
    .from(cmsBlocks)
    .where(eq(cmsBlocks.page, servicePage(newSlug)))
    .limit(1);
  let seoMoved = false;
  if (!taken) {
    const [moved] = await tx
      .update(cmsBlocks).set({ page: servicePage(newSlug) }).where(eq(cmsBlocks.page, servicePage(oldSlug)));
    seoMoved = moved.affectedRows > 0;
  }

  const menus: string[] = [];
  for (const menu of await tx.select().from(cmsMenus).for("update")) {
    const draft = renameServiceInMenu(menu.draft, oldSlug, newSlug);
    const published = menu.published ? renameServiceInMenu(menu.published, oldSlug, newSlug) : null;
    if (!draft.changed && !published?.changed) continue;
    await tx
      .update(cmsMenus)
      .set({ draft: draft.content, published: published?.content ?? null })
      .where(eq(cmsMenus.key, menu.key));
    menus.push(menu.key);
  }
  return { redirects: pairs.map((p) => p.from), seoMoved, menus };
}
