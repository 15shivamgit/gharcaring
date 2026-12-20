import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsBlocks, cmsBlockVersions, cmsSettings } from "@/lib/db/schema";
import { listCmsSettingRows, listDraftBlocks, listMediaOptions, readBlocks, readMediaInfo } from "@/lib/data/cms";
import { publishBlocks, saveBlockDraft } from "@/lib/services/cms";
import { saveSiteSettings } from "@/lib/services/site-settings";
import { deleteMedia, updateMedia, uploadMedia } from "@/lib/services/media";
import { HOME_PAGE, homeDefaults } from "@/lib/cms/home";
import { siteSettingDefaults } from "@/lib/cms/site-settings";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T10 (09 §7.1, §7.2, §7.4): the home page's sections are checked on save; a publish needs both
// languages and the hero image's alt texts; the public home page reads published sections over
// today's texts (drafts only in Draft Mode); site settings save per group with a lock and audit.
// The home page and the site settings are global: whatever the database had is put back after.

const preview = vi.hoisted(() => ({ on: false }));
const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: preview.on }) }));
const { getHomeContent, getSiteSettings } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const defaults = homeDefaults(en, hi);
let editor: Actor;
let agent: Actor;
let customer: Actor;
let saved: {
  blocks: (typeof cmsBlocks.$inferSelect)[];
  versions: (typeof cmsBlockVersions.$inferSelect)[];
  settings: (typeof cmsSettings.$inferSelect)[];
};

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  // The problems in any order.
  if (detail !== undefined) expect((error as AppError).message.split(",").sort()).toEqual(detail.split(",").sort());
}

async function clearHome() {
  const ids = (await db.select({ id: cmsBlocks.id }).from(cmsBlocks).where(eq(cmsBlocks.page, HOME_PAGE))).map((b) => b.id);
  if (ids.length) {
    await db.delete(cmsBlockVersions).where(inArray(cmsBlockVersions.blockId, ids));
    await db.delete(cmsBlocks).where(inArray(cmsBlocks.id, ids));
  }
  await db.delete(cmsSettings);
}

/** The lock the editor loaded: the row's updatedAt, or null when never saved. */
async function loadedOf(type: string): Promise<string | null> {
  const [row] = await db.select({ updatedAt: cmsBlocks.updatedAt }).from(cmsBlocks).where(and(eq(cmsBlocks.page, HOME_PAGE), eq(cmsBlocks.type, type)));
  return row ? row.updatedAt.toISOString() : null;
}

const heroData = (extra: Record<string, unknown> = {}) => ({ ...defaults.hero, titleEn: "Repairs made easy, fast", titleHi: "रिपेयर अब आसान, जल्दी", ...extra });
const save = async (type: string, data: Record<string, unknown>, { sort = 0, visible = true } = {}) =>
  saveBlockDraft(editor, { page: HOME_PAGE, type, content: { sort, visible, data }, loaded: await loadedOf(type) });

/** A WebP (VP8X header) of the given size: enough for type and dimension checks. */
function webp(width: number, height: number): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
  return Uint8Array.from([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBPVP8X"), 10, 0, 0, 0, 0, 0, 0, 0, w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff]);
}

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  customer = await createTestUser("customer");
  users.push(editor.userId, agent.userId, customer.userId);
  const blocks = await db.select().from(cmsBlocks).where(eq(cmsBlocks.page, HOME_PAGE));
  const versions = blocks.length ? await db.select().from(cmsBlockVersions).where(inArray(cmsBlockVersions.blockId, blocks.map((b) => b.id))) : [];
  saved = { blocks, versions, settings: await db.select().from(cmsSettings) };
  await clearHome();
});

afterAll(async () => {
  await clearHome();
  if (saved.blocks.length) await db.insert(cmsBlocks).values(saved.blocks);
  if (saved.versions.length) await db.insert(cmsBlockVersions).values(saved.versions);
  if (saved.settings.length) await db.insert(cmsSettings).values(saved.settings);
  await deleteTestUsers(users);
  await closeDb();
});

describe("home page sections", () => {
  it("an empty CMS shows today's texts; the install-app card is shown too (home redesign)", async () => {
    preview.on = false;
    const home = await getHomeContent("en");
    expect(home.sections.map((s) => s.type)).toEqual(["hero", "trust_badges", "featured_services", "how_it_works", "cities", "testimonials", "faq_preview", "partner_cta", "install_cta"]);
    expect(home.sections[0]!.data).toMatchObject({ title: en.home.heroTitle, accent: en.home.heroTitleAccent, imageId: "" });
    expect(home.media).toEqual({});
    expect((await getHomeContent("hi")).sections[0]!.data.title).toBe(hi.home.heroTitle);
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:home", "cms:media");
  });

  it("a draft must match its section: known type, known keys, icons and list sizes", async () => {
    const draft = (type: string, data: Record<string, unknown>) => saveBlockDraft(editor, { page: HOME_PAGE, type, content: { sort: 0, visible: true, data }, loaded: null });
    await expectCode(draft("faq", {}), "VALIDATION");
    await expectCode(draft("hero", heroData({ bogus: "x" })), "VALIDATION");
    await expectCode(draft("hero", heroData({ titleEn: "x".repeat(61) })), "VALIDATION");
    await expectCode(draft("trust_badges", { items: [{ icon: "rocket", labelEn: "", labelHi: "" }] }), "VALIDATION");
    await expectCode(draft("trust_badges", { items: Array.from({ length: 5 }, () => ({ icon: "star", labelEn: "a", labelHi: "b" })) }), "VALIDATION");
    await expectCode(draft("how_it_works", { ...defaults.how_it_works, steps: (defaults.how_it_works.steps as unknown[]).slice(0, 3) }), "VALIDATION");
    expect(await db.select().from(cmsBlocks).where(eq(cmsBlocks.page, HOME_PAGE))).toEqual([]);
  });

  it("publishing needs both languages and an image with alt texts in both", async () => {
    await save("hero", heroData({ titleHi: "" }));
    await save("how_it_works", { ...defaults.how_it_works, steps: (defaults.how_it_works.steps as Record<string, string>[]).map((s, i) => (i === 2 ? { ...s, bodyEn: "" } : s)) }, { sort: 3 });
    await expectCode(publishBlocks(editor, HOME_PAGE), "CONTENT_INCOMPLETE", "hero.title,how_it_works.steps.2.body");

    const image = await uploadMedia(editor, webp(1600, 800), "Hero AC.webp");
    await updateMedia(editor, image.id, { name: "Hero AC", altEn: "Technician fixing an AC", altHi: "" });
    await save("hero", heroData({ imageId: image.id }));
    await save("how_it_works", defaults.how_it_works, { sort: 3 });
    await expectCode(publishBlocks(editor, HOME_PAGE), "CONTENT_INCOMPLETE", "hero.image");
    await save("hero", heroData({ imageId: "0193a5b2-7c1d-7e00-8000-0000000000ff" }));
    await expectCode(publishBlocks(editor, HOME_PAGE), "CONTENT_INCOMPLETE", "hero.image");
    expect(await db.select().from(cmsBlockVersions).where(inArray(cmsBlockVersions.blockId, (await listDraftBlocks(editor, HOME_PAGE)).map((b) => b.id)))).toEqual([]);

    await updateMedia(editor, image.id, { name: "Hero AC", altEn: "Technician fixing an AC", altHi: "एसी ठीक करता टेक्नीशियन" });
    await save("hero", heroData({ imageId: image.id }));
    expect(await publishBlocks(editor, HOME_PAGE, "Winter headline")).toEqual({ count: 2, tag: "cms:home" });

    // The live page: the new headline, the image with its size and alt texts.
    preview.on = false;
    const home = await getHomeContent("en");
    expect(home.sections[0]!.data).toMatchObject({ title: "Repairs made easy, fast", imageId: image.id });
    expect(home.media[image.id]).toEqual({ width: 1600, height: 800, altEn: "Technician fixing an AC", altHi: "एसी ठीक करता टेक्नीशियन" });
    expect((await getHomeContent("hi")).sections[0]!.data.title).toBe("रिपेयर अब आसान, जल्दी");
    // A live image can't be deleted.
    await expectCode(deleteMedia(editor, image.id), "MEDIA_IN_USE");
  });

  it("order and visibility: drafts show only in Draft Mode; hidden sections are read for the editor", async () => {
    await save("trust_badges", defaults.trust_badges, { sort: 1, visible: false });
    await save("partner_cta", { ...defaults.partner_cta, titleEn: "Join us", titleHi: "जुड़ें" }, { sort: 1 });
    preview.on = true;
    const draft = await getHomeContent("en");
    expect(draft.sections.map((s) => s.type)).toEqual(["hero", "partner_cta", "featured_services", "how_it_works", "cities", "testimonials", "faq_preview", "install_cta"]);
    expect(draft.sections[1]!.data.title).toBe("Join us");
    preview.on = false;
    expect((await getHomeContent("en")).sections.map((s) => s.type)).toEqual(["hero", "trust_badges", "featured_services", "how_it_works", "cities", "testimonials", "faq_preview", "partner_cta", "install_cta"]);

    expect((await readBlocks(HOME_PAGE, { draft: true })).map((b) => b.type).sort()).toEqual(["hero", "how_it_works", "partner_cta"]);
    expect((await readBlocks(HOME_PAGE, { draft: true, withHidden: true })).map((b) => b.type).sort()).toEqual(["hero", "how_it_works", "partner_cta", "trust_badges"]);
    const drafts = await listDraftBlocks(editor, HOME_PAGE);
    expect(drafts.find((b) => b.type === "trust_badges")).toMatchObject({ status: "draft", draft: { visible: false } });
    expect(drafts.find((b) => b.type === "hero")).toMatchObject({ status: "published" });

    await publishBlocks(editor, HOME_PAGE);
    expect((await getHomeContent("en")).sections.map((s) => s.type)).toEqual(["hero", "partner_cta", "featured_services", "how_it_works", "cities", "testimonials", "faq_preview", "install_cta"]);
  });

  it("editor lists need cms.edit; image info is public", async () => {
    for (const who of [agent, customer]) {
      await expectCode(listDraftBlocks(who, HOME_PAGE), "FORBIDDEN");
      await expectCode(listCmsSettingRows(who), "FORBIDDEN");
      await expectCode(listMediaOptions(who), "FORBIDDEN");
    }
    const options = await listMediaOptions(editor);
    const hero = options.find((m) => m.name === "Hero AC");
    expect(hero).toMatchObject({ width: 1600, height: 800, altEn: "Technician fixing an AC" });
    expect(await readMediaInfo([])).toEqual(new Map());
    expect((await readMediaInfo([hero!.id, "0193a5b2-7c1d-7e00-8000-0000000000ff"])).size).toBe(1);
  });
});

describe("site settings", () => {
  const contact = { email: "help@example.in", addressEn: "Boring Road, Patna", addressHi: "बोरिंग रोड, पटना", hoursEn: "8 am – 8 pm", hoursHi: "सुबह 8 – रात 8" };
  const social = { facebook: "https://facebook.com/gharcare", instagram: "", youtube: "", x: "" };

  it("needs cms.publish; bad input is refused", async () => {
    for (const who of [agent, customer]) await expectCode(saveSiteSettings(who, { values: { contact }, loaded: { contact: null } }), "FORBIDDEN");
    await expectCode(saveSiteSettings(editor, null), "VALIDATION");
    await expectCode(saveSiteSettings(editor, { values: { contact }, loaded: null }), "VALIDATION");
    await expectCode(saveSiteSettings(editor, { values: { phone: {} }, loaded: {} }), "VALIDATION");
    await expectCode(saveSiteSettings(editor, { values: { social: { ...social, x: "http://x.com/g" } }, loaded: {} }), "VALIDATION");
    await expectCode(saveSiteSettings(editor, { values: { contact: { ...contact, email: "nope" } }, loaded: {} }), "VALIDATION");
    await expectCode(saveSiteSettings(editor, { values: { seo: { ...siteSettingDefaults(en, hi).seo, titleEn: "x".repeat(61) } }, loaded: {} }), "VALIDATION");
    await expectCode(saveSiteSettings(editor, { values: { site: { taglineEn: "x", taglineHi: "y", extra: "z" } }, loaded: {} }), "VALIDATION");
    expect(await saveSiteSettings(editor, { values: {}, loaded: {} })).toEqual({ changed: [] });
    expect(await db.select().from(cmsSettings)).toEqual([]);
  });

  it("saves changed groups with a lock, audits them, and the website shows them", async () => {
    expect(await getSiteSettings("en")).toMatchObject({ tagline: en.common.tagline, email: "", social: [] });

    const first = await saveSiteSettings(editor, { values: { contact, social }, loaded: { contact: null, social: null } });
    expect(first.changed.sort()).toEqual(["contact", "social"]);
    const rows = await listCmsSettingRows(editor);
    const at = (key: string) => rows.find((r) => r.key === key)!.updatedAt.toISOString();
    expect(rows.find((r) => r.key === "contact")!.value).toEqual(contact);

    // Someone saved meanwhile, or a group saved since the form loaded: nothing is written.
    await expectCode(saveSiteSettings(editor, { values: { contact: { ...contact, email: "" } }, loaded: { contact: null } }), "CONTENT_CHANGED", "contact");
    await expectCode(saveSiteSettings(editor, { values: { contact: { ...contact, email: "" } }, loaded: { contact: "2026-01-01T00:00:00.000Z" } }), "CONTENT_CHANGED");
    await expectCode(saveSiteSettings(editor, { values: { footer: { textEn: "a", textHi: "b" }, contact: { ...contact, email: "" } }, loaded: { footer: "2026-01-01T00:00:00.000Z", contact: at("contact") } }), "CONTENT_CHANGED", "footer");
    expect((await listCmsSettingRows(editor)).find((r) => r.key === "contact")!.value).toEqual(contact);

    // Unchanged groups aren't written.
    expect(await saveSiteSettings(editor, { values: { contact, social }, loaded: { contact: at("contact"), social: at("social") } })).toEqual({ changed: [] });
    const next = await saveSiteSettings(editor, { values: { contact: { ...contact, hoursHi: "" }, site: { taglineEn: "", taglineHi: "" } }, loaded: { contact: at("contact") } });
    expect(next.changed.sort()).toEqual(["contact", "site"]);

    const audits = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, editor.userId), eq(adminAuditLog.action, "cms.settings")));
    expect(audits).toHaveLength(4);
    expect(audits.map((a) => a.payload)).toContainEqual({ key: "contact", before: contact, after: { ...contact, hoursHi: "" } });
    expect(audits.map((a) => a.payload)).toContainEqual({ key: "social", before: null, after: social });

    // Public pages: saved values over today's texts; Hindi falls back to English; an empty pair uses the default.
    expect(await getSiteSettings("en")).toMatchObject({ tagline: en.common.tagline, email: "help@example.in", address: "Boring Road, Patna", hours: "8 am – 8 pm", social: [{ name: "facebook", href: social.facebook }] });
    expect(await getSiteSettings("hi")).toMatchObject({ tagline: hi.common.tagline, address: "बोरिंग रोड, पटना", hours: "8 am – 8 pm", seoTitle: hi.meta.homeTitle });
  });
});
