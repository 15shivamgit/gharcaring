import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsMenus, cmsPages } from "@/lib/db/schema";
import { listMenusForAdmin, readMenuTargets } from "@/lib/data/menus";
import { listActiveCategories } from "@/lib/data/catalog";
import { discardMenuDraft, publishMenu, saveMenuDraft } from "@/lib/services/menus";
import { createPage, publishPage, savePageDraft } from "@/lib/services/cms";
import { menuDefault, type MenuContent, type MenuItem } from "@/lib/cms/menus";
import { loadMessages } from "@/lib/i18n/messages";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, deleteTestUsers } from "./helpers";

// AC-T19 (09 §7.10 "How AC-T19 builds it"): a draft needs cms.edit, publishing cms.publish and the
// broken-link check (a page that isn't published blocks it); the lock; the audit; discarding; the
// editor's states and page list; the site shows the published menu, else today's default.

const draft = vi.hoisted(() => ({ isEnabled: false }));
const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => draft }));
const { getMenus } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const RAND = Math.random().toString(36).slice(2, 8);
const CAREERS = `careers-${RAND}`;

let editor: Actor;
let drafter: Actor;
let agent: Actor;
let saved: (typeof cmsMenus.$inferSelect)[] = [];
let col2: MenuContent;
let service: string;

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

const item = (id: string, type: MenuItem["type"], target: string, extra: Partial<MenuItem> = {}): MenuItem => ({
  id,
  type,
  target,
  labelEn: type.startsWith("auto") ? "" : `Label ${id}`,
  labelHi: type.startsWith("auto") ? "" : `लेबल ${id}`,
  visible: true,
  newTab: false,
  badge: false,
  ...extra,
});

const row = async (key: string) => (await db.select().from(cmsMenus).where(eq(cmsMenus.key, key)))[0];
const loadedOf = async (key: string) => (await row(key))?.updatedAt.toISOString() ?? null;
const audit = (action: string, key: string) =>
  db
    .select({ payload: adminAuditLog.payload })
    .from(adminAuditLog)
    .where(and(eq(adminAuditLog.action, action), eq(adminAuditLog.targetId, key), eq(adminAuditLog.adminId, editor.userId)));

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  users.push(editor.userId, agent.userId);
  drafter = { ...editor, staff: { ...editor.staff!, permissions: editor.staff!.permissions.filter((p) => p !== "cms.publish") } };
  // The table is site-wide: keep what was there and put it back afterwards.
  saved = await db.select().from(cmsMenus);
  await db.delete(cmsMenus);
  col2 = menuDefault("footer_col_2", await loadMessages("en"), await loadMessages("hi"));
  const services = await listActiveCategories();
  service = services[0]!.slug;
});

afterAll(async () => {
  await db.delete(cmsMenus);
  if (saved.length) await db.insert(cmsMenus).values(saved);
  await deleteTestUsers(users);
  await closeDb();
});

describe("menus", () => {
  it("starts from the default on the site and in the editor", async () => {
    await expectCode(listMenusForAdmin(agent), "FORBIDDEN");
    const { menus, pages, services } = await listMenusForAdmin(editor);
    expect(menus.map((m) => [m.key, m.state, m.updatedAt])).toEqual([
      ["header", "default", null],
      ["footer_col_1", "default", null],
      ["footer_col_2", "default", null],
      ["footer_col_3", "default", null],
      ["footer_bottom", "default", null],
    ]);
    expect(menus[2]!.content).toEqual(col2);
    expect(pages.find((p) => p.slug === "about")).toMatchObject({ live: true });
    expect(pages.find((p) => p.slug === "privacy")?.titleHi).toBeTruthy();
    expect(services.some((s) => s.slug === service)).toBe(true);

    const site = await getMenus("en");
    expect(site.footer_col_2.title).toBe(col2.titleEn);
    expect(site.footer_col_2.items.map((i) => i.href)).toEqual(["/en/track", "/en/faq", "/en/about", "/en/contact", "/en/become-a-partner"]);
    expect(site.footer_col_1.items.some((i) => i.href === `/en/services/${service}`)).toBe(true);
  });

  it("a draft needs cms.edit; the lock; the audit; the site keeps the live menu", async () => {
    const content: MenuContent = { ...col2, items: [...col2.items, item("careers", "page", CAREERS)] };
    await expectCode(saveMenuDraft(agent, { key: "footer_col_2", content, loaded: null }), "FORBIDDEN");
    await expectCode(saveMenuDraft(editor, { key: "nope", content, loaded: null }), "VALIDATION");
    await expectCode(saveMenuDraft(editor, { key: "footer_col_2", content, loaded: new Date().toISOString() }), "CONTENT_CHANGED");

    const first = await saveMenuDraft(drafter, { key: "footer_col_2", content, loaded: null });
    expect(first.tag).toBeNull();
    expect(await row("footer_col_2")).toMatchObject({ draft: content, published: null, publishedAt: null, updatedBy: editor.userId });
    await expectCode(saveMenuDraft(editor, { key: "footer_col_2", content, loaded: null }), "CONTENT_CHANGED");
    expect(await audit("cms.menu_save", "footer_col_2")).toEqual([{ payload: { before: null, after: content } }]);

    const { menus } = await listMenusForAdmin(editor);
    expect(menus[2]).toMatchObject({ state: "changed", content });
    expect((await getMenus("en")).footer_col_2.items).toHaveLength(5);
    // Draft Mode previews the draft (the page isn't live yet, so the item is left out there too).
    draft.isEnabled = true;
    expect((await getMenus("en")).footer_col_2.items).toHaveLength(5);
    draft.isEnabled = false;
  });

  it("a menu item pointing to an unpublished page blocks publishing; publishing the page lets it through", async () => {
    const loaded = await loadedOf("footer_col_2");
    const content: MenuContent = { ...col2, items: [...col2.items, item("careers", "page", CAREERS)] };
    await expectCode(publishMenu(drafter, { key: "footer_col_2", content, loaded }), "FORBIDDEN");
    await expectCode(publishMenu(editor, { key: "footer_col_2", content, loaded }), "CONTENT_INCOMPLETE", "careers:page");

    await createPage(editor, { slug: CAREERS, type: "info", titleEn: "Careers" });
    await expectCode(publishMenu(editor, { key: "footer_col_2", content, loaded }), "CONTENT_INCOMPLETE", "careers:page");
    const [page] = await db.select({ updatedAt: cmsPages.updatedAt }).from(cmsPages).where(eq(cmsPages.slug, CAREERS));
    await savePageDraft(editor, {
      slug: CAREERS,
      type: "info",
      content: { titleEn: "Careers", titleHi: "करियर", bodyEn: "Work with us.", bodyHi: "हमारे साथ काम करें।" },
      loaded: page!.updatedAt.toISOString(),
    });
    await publishPage(editor, CAREERS, "careers");
    expect((await readMenuTargets()).pages.has(CAREERS)).toBe(true);

    // Every other kind of problem, all at once.
    const broken: MenuContent = {
      titleEn: " ",
      titleHi: "",
      items: [
        item("a", "service", "no-such-service"),
        item("b", "url", "/no-such-page"),
        item("c", "url", "/track", { labelHi: " " }),
        item("d", "page", "gone-page", { visible: false }),
      ],
    };
    await expectCode(publishMenu(editor, { key: "footer_col_2", content: broken, loaded }), "CONTENT_INCOMPLETE", "titleEn,titleHi,a:service,b:link,c:labelHi");

    const live = await publishMenu(editor, { key: "footer_col_2", content, loaded });
    expect(live.tag).toBe("cms:menus");
    expect(await row("footer_col_2")).toMatchObject({ draft: content, published: content });
    expect(await audit("cms.menu_publish", "footer_col_2")).toEqual([{ payload: { before: null, after: content } }]);

    const en = await getMenus("en");
    expect(en.footer_col_2.items.at(-1)).toMatchObject({ label: "Label careers", href: `/en/${CAREERS}` });
    expect((await getMenus("hi")).footer_col_2.items.at(-1)).toMatchObject({ label: "लेबल careers", href: `/hi/${CAREERS}` });
    expect((await listMenusForAdmin(editor)).menus[2]).toMatchObject({ state: "published" });
    expect((await listMenusForAdmin(editor)).pages.find((p) => p.slug === CAREERS)).toMatchObject({ titleEn: "Careers", titleHi: "करियर", live: true });

    // Publishing the same thing again changes nothing on the site.
    const publishedAt = (await row("footer_col_2"))!.publishedAt!.getTime();
    const again = await publishMenu(editor, { key: "footer_col_2", content, loaded: live.updatedAt });
    expect(again.tag).toBeNull();
    expect(await audit("cms.menu_publish", "footer_col_2")).toHaveLength(1);
    expect((await row("footer_col_2"))!.publishedAt!.getTime()).toBe(publishedAt);
  });

  it("services and the header's sub-items", async () => {
    const header: MenuContent = {
      titleEn: "",
      titleHi: "",
      items: [item("svc", "url", "/#services", { children: [item("one", "service", service, { badge: true }), item("off", "url", "/faq", { visible: false })] })],
    };
    const done = await publishMenu(editor, { key: "header", content: header, loaded: null });
    expect(done.tag).toBe("cms:menus");
    const view = (await getMenus("en")).header;
    expect(view.items).toHaveLength(1);
    expect(view.items[0]!.children).toEqual([expect.objectContaining({ href: `/en/services/${service}`, badge: true })]);
    await expectCode(publishMenu(editor, { key: "header", content: { ...header, titleEn: "Menu" }, loaded: done.updatedAt }), "VALIDATION");
    await expectCode(publishMenu(editor, { key: "header", content: { ...header, items: [item("auto", "auto_services", "")] }, loaded: done.updatedAt }), "VALIDATION");
  });

  it("discarding puts the published copy back, else the default", async () => {
    await expectCode(discardMenuDraft(agent, { key: "footer_col_2", loaded: null }), "FORBIDDEN");
    await expectCode(discardMenuDraft(editor, { key: "nope", loaded: null }), "NOT_FOUND");
    await expectCode(discardMenuDraft(editor, { key: "footer_col_2", loaded: 5 }), "VALIDATION", "loaded");
    expect(await discardMenuDraft(editor, { key: "footer_col_1", loaded: null })).toEqual({ updatedAt: null, tag: null });

    // A published menu: the draft goes back to the published copy.
    const published = (await row("footer_col_2"))!.published!;
    const changed = await saveMenuDraft(editor, { key: "footer_col_2", content: { ...published, titleEn: "Help us" }, loaded: await loadedOf("footer_col_2") });
    expect((await listMenusForAdmin(editor)).menus[2]).toMatchObject({ state: "changed" });
    await expectCode(discardMenuDraft(editor, { key: "footer_col_2", loaded: null }), "CONTENT_CHANGED");
    const back = await discardMenuDraft(editor, { key: "footer_col_2", loaded: changed.updatedAt });
    expect(back.tag).toBeNull();
    expect((await row("footer_col_2"))!.draft).toEqual(published);

    // Never published: back to the default.
    const bottom = menuDefault("footer_bottom", await loadMessages("en"), await loadMessages("hi"));
    const saved2 = await saveMenuDraft(editor, { key: "footer_bottom", content: { ...bottom, items: bottom.items.slice(1) }, loaded: null });
    await discardMenuDraft(editor, { key: "footer_bottom", loaded: saved2.updatedAt });
    expect((await row("footer_bottom"))!.draft).toEqual(bottom);
    expect((await listMenusForAdmin(editor)).menus[4]).toMatchObject({ state: "default" });
    const discards = await audit("cms.menu_save", "footer_bottom");
    expect(discards.at(-1)!.payload).toMatchObject({ discarded: true, after: bottom });
  });
});
