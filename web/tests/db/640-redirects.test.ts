import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsBlocks, cmsMenus, redirects, serviceCategories } from "@/lib/db/schema";
import { createCategory, updateCategory } from "@/lib/data/catalog";
import { listRedirects } from "@/lib/data/admin-redirects";
import { deleteRedirect, importRedirects, saveRedirect } from "@/lib/services/redirects";
import { servicePage } from "@/lib/cms/service-seo";
import { servicePaths } from "@/lib/redirects/paths";
import { findRedirect, flushHits, resetRedirectRuntime } from "@/lib/redirects/runtime";
import { mysqlRedirectStore } from "@/lib/redirects/mysql-store";
import type { MenuContent } from "@/lib/cms/menus";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { SEED_CATEGORIES, seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, deleteTestUsers } from "./helpers";

// AC-T21 (09 §7.11): manual redirects (chains, loops, CSV), a service's slug change (redirects,
// SEO block, menus, rename back) and the proxy's map with its batched hit counter.

const db = requireDb();
const run = Math.random().toString(36).slice(2, 8);
const p = (name: string) => `/zz-t21-${run}-${name}`;
const slugA = `test-t21-${run}-a`;
const slugB = `test-t21-${run}-b`;
const menuKey = `zz-t21-${run}`;
const created: string[] = [];
let editor: Actor;
let finance: Actor;
let manager: Actor;

async function rejects(promise: Promise<unknown>, code: ErrorCode) {
  await expect(promise).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function rows(prefix: string) {
  const list = await db.select({ from: redirects.fromPath, to: redirects.toPath, status: redirects.status, source: redirects.source }).from(redirects).where(like(redirects.fromPath, `${prefix}%`));
  return Object.fromEntries(list.map((r) => [r.from, `${r.to} ${r.status} ${r.source}`]));
}

const mine = () => or(like(redirects.fromPath, `/zz-t21-${run}-%`), like(redirects.fromPath, `%/test-t21-${run}-%`));

beforeAll(async () => {
  await seedCatalog(db);
  editor = await createTestStaff("content_editor");
  finance = await createTestStaff("finance");
  manager = await createTestStaff("ops_manager"); // services: catalog.edit
  created.push(editor.userId, finance.userId, manager.userId);
});

afterAll(async () => {
  const ids = (await db.select({ id: redirects.id }).from(redirects).where(mine())).map((r) => r.id);
  const cats = (await db.select({ id: serviceCategories.id }).from(serviceCategories).where(like(serviceCategories.slug, `test-t21-${run}-%`))).map((r) => r.id);
  await db.delete(redirects).where(mine());
  await db.delete(cmsBlocks).where(inArray(cmsBlocks.page, [servicePage(slugA), servicePage(slugB)]));
  await db.delete(cmsMenus).where(eq(cmsMenus.key, menuKey));
  if (ids.length + cats.length) await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, [...ids, ...cats]));
  if (cats.length) await db.delete(serviceCategories).where(inArray(serviceCategories.id, cats));
  await deleteTestUsers(created);
  await closeDb();
});

describe("manual redirects", () => {
  it("cms.edit only; paths are checked; the same address twice is refused", async () => {
    await rejects(saveRedirect(finance, null, { from: p("a"), to: p("b"), status: 301 }), "FORBIDDEN");
    await rejects(listRedirects(finance), "FORBIDDEN");
    await rejects(saveRedirect(editor, null, { from: "/admin/x", to: p("b"), status: 301 }), "REDIRECT_PATH");
    await rejects(saveRedirect(editor, null, { from: "/", to: p("b"), status: 301 }), "REDIRECT_PATH");
    await rejects(saveRedirect(editor, null, { from: p("a"), to: "https://evil.example", status: 301 }), "REDIRECT_PATH");
    await rejects(saveRedirect(editor, null, { from: p("a"), to: p("b"), status: 307 }), "VALIDATION");
    await rejects(saveRedirect(editor, null, { from: `/en${p("a")}`, to: p("a"), status: 301 }), "REDIRECT_LOOP");
    await rejects(saveRedirect(editor, null, null), "REDIRECT_PATH");

    const id = await saveRedirect(editor, null, { from: `/hi${p("a")}/`, to: p("b"), status: 301 });
    expect(await rows(p(""))).toEqual({ [p("a")]: `${p("b")} 301 manual` });
    await rejects(saveRedirect(editor, null, { from: p("a"), to: p("c"), status: 301 }), "REDIRECT_EXISTS");
    const [audit] = await db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id));
    expect(audit).toMatchObject({ action: "redirect.create", adminId: editor.userId, payload: { after: { from: p("a"), to: p("b"), status: 301 }, rewritten: [] } });
    expect((await listRedirects(editor)).find((r) => r.id === id)).toMatchObject({ from: p("a"), to: p("b"), status: 301, source: "manual", hits: 0, lastHitAt: null });
  });

  it("chains stay one hop; loops are refused; edits and deletes", async () => {
    // a → b exists. b → c makes a → c too; c → a would loop.
    const bc = await saveRedirect(editor, null, { from: p("b"), to: p("c"), status: 302 });
    expect(await rows(p(""))).toEqual({ [p("a")]: `${p("c")} 301 manual`, [p("b")]: `${p("c")} 302 manual` });
    await rejects(saveRedirect(editor, null, { from: p("c"), to: p("a"), status: 301 }), "REDIRECT_LOOP");
    // x → a stores x → c.
    await saveRedirect(editor, null, { from: p("x"), to: p("a"), status: 301 });
    expect((await rows(p("x")))[p("x")]).toBe(`${p("c")} 301 manual`);

    // Edit b → c into d → e (a new old address): b goes, d comes.
    await saveRedirect(editor, bc, { from: p("d"), to: p("e"), status: 301 });
    const after = await rows(p(""));
    expect(after[p("b")]).toBeUndefined();
    expect(after[p("d")]).toBe(`${p("e")} 301 manual`);
    await rejects(saveRedirect(editor, bc, { from: p("d"), to: p("e"), status: 301 }), "NOT_FOUND");
    const [d] = await db.select({ id: redirects.id }).from(redirects).where(eq(redirects.fromPath, p("d")));
    await rejects(saveRedirect(editor, d!.id, { from: p("a"), to: p("e"), status: 301 }), "REDIRECT_EXISTS");
    await saveRedirect(editor, d!.id, { from: p("d"), to: p("f"), status: 302 });
    expect((await rows(p("d")))[p("d")]).toBe(`${p("f")} 302 manual`);
    // The edit that moved b → c to d → e is logged on the new row too.
    const [moved, updated] = await db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, d!.id)).orderBy(adminAuditLog.id);
    expect(moved).toMatchObject({ action: "redirect.update", payload: { before: { from: p("b"), to: p("c"), status: 302 }, after: { from: p("d"), to: p("e"), status: 301 } } });
    expect(updated).toMatchObject({ action: "redirect.update", payload: { before: { from: p("d"), to: p("e"), status: 301 }, after: { from: p("d"), to: p("f"), status: 302 } } });

    await rejects(deleteRedirect(finance, d!.id), "FORBIDDEN");
    await deleteRedirect(editor, d!.id);
    await rejects(deleteRedirect(editor, d!.id), "NOT_FOUND");
    expect((await rows(p("d")))[p("d")]).toBeUndefined();
    const trail = await db.select({ action: adminAuditLog.action }).from(adminAuditLog).where(eq(adminAuditLog.targetId, d!.id)).orderBy(adminAuditLog.id);
    expect(trail.map((a) => a.action)).toEqual(["redirect.update", "redirect.update", "redirect.delete"]);
  });

  it("CSV import: good lines saved (existing updated), bad ones listed", async () => {
    await rejects(importRedirects(editor, ""), "VALIDATION");
    await rejects(importRedirects(editor, Array.from({ length: 501 }, (_, i) => `${p(`m${i}`)},/x`).join("\n")), "REDIRECT_TOO_MANY");
    await rejects(importRedirects(finance, "/a,/b"), "FORBIDDEN");
    const text = ["from,to,status", `${p("i1")},${p("i2")}`, `${p("x")},${p("y")},302`, `${p("i3")},nope`, `${p("y")},${p("x")}`, `${p("i4")},${p("i1")},302`].join("\n");
    const result = await importRedirects(editor, text);
    expect(result).toEqual({ added: 2, updated: 1, problems: [{ line: 4, reason: "to" }, { line: 5, reason: "loop" }] });
    const now = await rows(p("i"));
    expect(now).toEqual({ [p("i1")]: `${p("i2")} 301 import`, [p("i4")]: `${p("i2")} 302 import` });
    expect((await rows(p("x")))[p("x")]).toBe(`${p("y")} 302 manual`);
    const imports = await db.select({ payload: adminAuditLog.payload }).from(adminAuditLog).where(and(eq(adminAuditLog.action, "redirect.import"), eq(adminAuditLog.adminId, editor.userId)));
    expect(imports).toEqual([{ payload: { added: [p("i1"), p("i4")], updated: [p("x")], problems: result.problems } }]);
  });
});

describe("a service's new web address", () => {
  it("adds 301s from every old address, moves the SEO block and menu items; renaming back undoes it", async () => {
    const c = await createCategory(manager, { ...SEED_CATEGORIES[0]!, slug: slugA, nameEn: "T21 Repair", nameHi: "T21 रिपेयर", sortOrder: 991 });
    const seo = { sort: 0, visible: true, data: { titleEn: "T21", titleHi: "T21", descriptionEn: "", descriptionHi: "", imageId: "" } };
    await db.insert(cmsBlocks).values({ id: crypto.randomUUID(), page: servicePage(slugA), type: "seo", draft: seo, published: seo, status: "published" });
    const item = (id: string, type: "service" | "url", target: string) => ({ id, type, target, labelEn: "x", labelHi: "x", visible: true, newTab: false, badge: false });
    const menu: MenuContent = { titleEn: "", titleHi: "", items: [item("s", "service", slugA), item("u", "url", `/patna/${slugA}`), item("o", "service", "ac-repair")] };
    await db.insert(cmsMenus).values({ key: menuKey, draft: menu, published: menu });
    // An old manual redirect to the service page now ends at the new address.
    await saveRedirect(editor, null, { from: p("promo"), to: `/services/${slugA}`, status: 302 });

    await updateCategory(manager, c.id, { slug: slugB });
    const expected = Object.fromEntries(servicePaths(slugA).map((from, i) => [from, `${servicePaths(slugB)[i]} 301 auto`]));
    const moved = await db.select({ from: redirects.fromPath, to: redirects.toPath, status: redirects.status, source: redirects.source }).from(redirects).where(like(redirects.fromPath, `%/${slugA}`));
    expect(Object.fromEntries(moved.map((r) => [r.from, `${r.to} ${r.status} ${r.source}`]))).toEqual(expected);
    expect((await rows(p("promo")))[p("promo")]).toBe(`/services/${slugB} 302 manual`);
    expect(await db.select({ page: cmsBlocks.page }).from(cmsBlocks).where(inArray(cmsBlocks.page, [servicePage(slugA), servicePage(slugB)]))).toEqual([{ page: servicePage(slugB) }]);
    const [m] = await db.select().from(cmsMenus).where(eq(cmsMenus.key, menuKey));
    expect(m!.draft.items.map((i) => i.target)).toEqual([slugB, `/patna/${slugB}`, "ac-repair"]);
    expect(m!.published!.items.map((i) => i.target)).toEqual([slugB, `/patna/${slugB}`, "ac-repair"]);
    const [, audit] = await db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, c.id)).orderBy(adminAuditLog.id);
    expect(audit).toMatchObject({ action: "category.update", payload: { before: { slug: slugA }, after: { slug: slugB }, moved: { seoMoved: true, redirects: servicePaths(slugA) } } });
    expect((audit!.payload as { moved: { menus: string[] } }).moved.menus).toContain(menuKey);

    // Renamed back: the old addresses are live again, the new ones redirect to them.
    await updateCategory(manager, c.id, { slug: slugA });
    const back = await db.select({ from: redirects.fromPath, to: redirects.toPath }).from(redirects).where(or(like(redirects.fromPath, `%/${slugA}`), like(redirects.fromPath, `%/${slugB}`)));
    expect(Object.fromEntries(back.map((r) => [r.from, r.to]))).toEqual(Object.fromEntries(servicePaths(slugB).map((from, i) => [from, servicePaths(slugA)[i]])));
    expect((await rows(p("promo")))[p("promo")]).toBe(`/services/${slugA} 302 manual`);
    expect(await db.select({ page: cmsBlocks.page }).from(cmsBlocks).where(inArray(cmsBlocks.page, [servicePage(slugA), servicePage(slugB)]))).toEqual([{ page: servicePage(slugA) }]);
  });
});

describe("the proxy's map", () => {
  it("finds a saved redirect and writes its hits in a batch", async () => {
    const store = mysqlRedirectStore()!;
    resetRedirectRuntime();
    const hit = await findRedirect(store, `/en/services/${slugB}`, "en");
    expect(hit).toEqual({ pathname: `/en/services/${slugA}`, status: 301 });
    await findRedirect(store, `/services/${slugB}`, "hi");
    await flushHits(store);
    const [row] = await db.select({ hits: redirects.hits, lastHitAt: redirects.lastHitAt }).from(redirects).where(eq(redirects.fromPath, `/services/${slugB}`));
    expect(row!.hits).toBe(2);
    expect(row!.lastHitAt).toBeInstanceOf(Date);
    resetRedirectRuntime();
  });
});
