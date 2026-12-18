import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, serviceCategories } from "@/lib/db/schema";
import { createCategory, updateCategory } from "@/lib/data/catalog";
import { getCityPageForAdmin, listCityPagesForAdmin, listServiceSeoForAdmin, readCityPage, readPublishedCityPages } from "@/lib/data/cms-city-pages";
import { saveCityPage } from "@/lib/services/cms-city-pages";
import { publishBlocks, saveBlockDraft } from "@/lib/services/cms";
import { uploadMedia, updateMedia } from "@/lib/services/media";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { SEED_CATEGORIES } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P8-T07 + AC-T14 (09 §7.3): city × service pages — draft → publish with the publish check, the
// optimistic lock, permissions, audit and cache tag; public reads see only published pages; the
// sitemap lists them. Service-page SEO is a `seo` block with a fixed shape and its own publish check.

const preview = vi.hoisted(() => ({ on: false }));
const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: preview.on }) }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
const { getCityPage, getPublishedCityPages, getServiceSeo } = await import("@/lib/cms/cached");
const { default: sitemap } = await import("@/app/sitemap");

const db = requireDb();
const users: string[] = [];
const serviceIds: string[] = [];
const RAND = Math.random().toString(36).slice(2, 8);
const SLUG = `test-p8t07-${RAND}`;

let owner: Actor;
let editor: Actor; // content editor: cms.edit + cms.publish
let agent: Actor; // ops agent: no CMS permissions
let serviceId = "";
let inactiveId = "";

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

const intro = (word: string) => `${word} ${RAND}: same-day AC repair across the city by checked technicians with clear prices and a 30-day warranty.`;
const SEO = { titleEn: "AC repair in Begusarai", titleHi: "बेगूसराय में AC रिपेयर", descriptionEn: "Book a checked technician.", descriptionHi: "जाँचे हुए टेक्नीशियन बुक करें।" };
const input = (over: Record<string, unknown> = {}) => ({
  city: "begusarai",
  serviceId,
  introEn: intro("Begusarai"),
  introHi: intro("बेगूसराय"),
  areas: { en: ["Ulao", "Bishnupur"], hi: ["उलाव"] },
  seo: SEO,
  isPublished: false,
  loaded: null,
  ...over,
});

beforeAll(async () => {
  const admin = await createTestUser("admin");
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  owner = admin;
  users.push(admin.userId, editor.userId, agent.userId);
  const base = { ...SEED_CATEGORIES[0]!, sortOrder: 991 };
  serviceId = (await createCategory(owner, { ...base, slug: SLUG, nameEn: "Test P8T07", nameHi: "टेस्ट P8T07" })).id;
  inactiveId = (await createCategory(owner, { ...base, slug: `${SLUG}-off`, nameEn: "Test P8T07 off", nameHi: "टेस्ट P8T07 बंद", isActive: false })).id;
  serviceIds.push(serviceId, inactiveId);
});

afterAll(async () => {
  await deleteTestUsers(users); // their city pages and seo blocks go first
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, serviceIds));
  await db.delete(serviceCategories).where(inArray(serviceCategories.id, serviceIds));
  await closeDb();
});

describe("city pages", () => {
  let loaded = "";

  it("a draft is private; publishing needs the check and makes it public, in the sitemap", async () => {
    const draft = await saveCityPage(editor, input(), { now: new Date("2026-12-18T05:00:00Z") });
    expect(draft).toEqual({ updatedAt: "2026-12-18T05:00:00.000Z", tag: null }); // nothing live changed
    loaded = draft.updatedAt;

    expect(await readCityPage("begusarai", serviceId)).toBeNull();
    expect(await readCityPage("begusarai", serviceId, { draft: true })).toMatchObject({ introEn: intro("Begusarai"), isPublished: false });
    expect(await getCityPage("begusarai", serviceId, "en")).toBeNull();
    preview.on = true;
    try {
      expect(await getCityPage("begusarai", serviceId, "hi")).toMatchObject({ intro: intro("बेगूसराय"), areas: ["उलाव"], title: SEO.titleHi, published: false });
    } finally {
      preview.on = false;
    }
    expect((await getCityPageForAdmin(editor, "begusarai", serviceId))?.updatedAt).toBe(loaded);

    // Too-short Hindi intro and a one-sided title keep it from going live.
    await expectCode(
      saveCityPage(editor, input({ introHi: "छोटा", seo: { ...SEO, titleHi: "" }, isPublished: true, loaded })),
      "CONTENT_INCOMPLETE",
      "introHi,seoTitle",
    );

    const live = await saveCityPage(editor, input({ isPublished: true, loaded }), { now: new Date("2026-12-18T05:01:00Z") });
    expect(live.tag).toBe("cms:city-pages");
    loaded = live.updatedAt;
    expect(await getCityPage("begusarai", serviceId, "en")).toMatchObject({ intro: intro("Begusarai"), areas: ["Ulao", "Bishnupur"], title: SEO.titleEn, published: true });
    // Hindi areas fall back to English when empty — here Hindi has its own list.
    expect((await getCityPage("begusarai", serviceId, "hi"))?.areas).toEqual(["उलाव"]);
    expect(await readPublishedCityPages()).toContainEqual({ city: "begusarai", serviceId });
    expect(await getPublishedCityPages()).toContainEqual({ city: "begusarai", serviceId });
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith(`/en/begusarai/${SLUG}`))).toBe(true);
    expect(urls.some((u) => u.endsWith(`/hi/begusarai/${SLUG}`))).toBe(true);
    expect(urls.some((u) => u.endsWith(`/en/patna/${SLUG}`))).toBe(false);

    const audit = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.targetId, serviceId), eq(adminAuditLog.action, "cms.city_page_save"))).orderBy(adminAuditLog.id);
    expect(audit).toHaveLength(2);
    expect(audit[0]!.payload).toMatchObject({ city: "begusarai", before: null, after: { isPublished: false } });
    expect(audit[1]!.payload).toMatchObject({ city: "begusarai", before: { isPublished: false }, after: { isPublished: true } });
  });

  it("another published page can't reuse the same intro (spaces and case folded)", async () => {
    const copy = { introEn: `  ${intro("Begusarai").toUpperCase()} `, introHi: intro("मुंगेर") };
    await expectCode(saveCityPage(editor, input({ city: "samastipur", ...copy, isPublished: true })), "CONTENT_INCOMPLETE", "introEn:duplicate");
    // As a draft it saves; the admin grid lists both rows.
    await saveCityPage(editor, input({ city: "samastipur", ...copy }));
    const rows = (await listCityPagesForAdmin(editor)).filter((r) => r.serviceId === serviceId);
    expect(rows.map((r) => [r.city, r.isPublished]).sort()).toEqual([
      ["begusarai", true],
      ["samastipur", false],
    ]);
  });

  it("the lock: a stale or missing loaded time is CONTENT_CHANGED; a new row needs loaded null", async () => {
    await expectCode(saveCityPage(editor, input({ isPublished: true, loaded: "2026-01-01T00:00:00.000Z" })), "CONTENT_CHANGED");
    await expectCode(saveCityPage(editor, input({ isPublished: true, loaded: null })), "CONTENT_CHANGED");
    await expectCode(saveCityPage(editor, input({ city: "patna", loaded })), "CONTENT_CHANGED");
  });

  it("unpublishing needs cms.publish and answers the tag; then it leaves the sitemap", async () => {
    const off = await saveCityPage(editor, input({ isPublished: false, loaded }));
    expect(off.tag).toBe("cms:city-pages");
    loaded = off.updatedAt;
    expect(await readCityPage("begusarai", serviceId)).toBeNull();
    expect(await getPublishedCityPages()).not.toContainEqual({ city: "begusarai", serviceId });
  });

  it("an inactive or unknown service is NOT_FOUND; a published page of a hidden service leaves the sitemap", async () => {
    await expectCode(saveCityPage(editor, input({ serviceId: inactiveId })), "NOT_FOUND");
    await expectCode(saveCityPage(editor, input({ serviceId: "0193a5b2-7c1d-7e00-8000-000000000001" })), "NOT_FOUND");
    const live = await saveCityPage(editor, input({ isPublished: true, loaded }));
    loaded = live.updatedAt;
    const inSitemap = async () => (await sitemap()).some((e) => e.url.endsWith(`/en/begusarai/${SLUG}`));
    expect(await inSitemap()).toBe(true);
    await updateCategory(owner, serviceId, { isActive: false });
    try {
      expect(await inSitemap()).toBe(false);
    } finally {
      await updateCategory(owner, serviceId, { isActive: true });
    }
  });

  it("bad input is VALIDATION; staff without CMS rights are FORBIDDEN, an editor without publish can't touch a live page", async () => {
    await expectCode(saveCityPage(editor, input({ city: "delhi" })), "VALIDATION");
    await expectCode(saveCityPage(editor, input({ areas: { en: ["x".repeat(61)], hi: [] } })), "VALIDATION");
    await expectCode(saveCityPage(editor, input({ seo: { ...SEO, titleEn: "x".repeat(61) } })), "VALIDATION");
    await expectCode(saveCityPage(agent, input()), "FORBIDDEN");
    await expectCode(listCityPagesForAdmin(agent), "FORBIDDEN");
    await expectCode(getCityPageForAdmin(agent, "begusarai", serviceId), "FORBIDDEN");
    await expectCode(listServiceSeoForAdmin(agent), "FORBIDDEN");

    const noPublish: Actor = { ...editor, staff: { ...editor.staff!, permissions: editor.staff!.permissions.filter((p) => p !== "cms.publish") } };
    await expectCode(saveCityPage(noPublish, input({ city: "khagaria", isPublished: true })), "FORBIDDEN");
    await expectCode(saveCityPage(noPublish, input({ loaded })), "FORBIDDEN"); // the Begusarai page is live
    await saveCityPage(noPublish, input({ city: "khagaria" })); // a draft is fine
  });
});

describe("service-page SEO block", () => {
  const PAGE = `service:${SLUG}`;
  const seo = (over: Record<string, unknown> = {}) => ({ sort: 0, visible: true, data: { ...SEO, imageId: "", ...over } });

  it("checks the shape on save, the pairs and the image's alt texts on publish; the public page reads it", async () => {
    await expectCode(saveBlockDraft(editor, { page: PAGE, type: "seo", content: seo({ extra: 1 }), loaded: null }), "VALIDATION");
    await expectCode(saveBlockDraft(editor, { page: PAGE, type: "seo", content: seo({ titleEn: "x".repeat(61) }), loaded: null }), "VALIDATION");
    await expectCode(saveBlockDraft(editor, { page: PAGE, type: "seo", content: seo({ imageId: "nope" }), loaded: null }), "VALIDATION");

    const image = await uploadMedia(editor, webp(), "share.webp");
    const first = await saveBlockDraft(editor, { page: PAGE, type: "seo", content: seo({ descriptionHi: "", imageId: image.id }), loaded: null });
    await expectCode(publishBlocks(editor, PAGE), "CONTENT_INCOMPLETE", "seo.description,seo.image");

    await updateMedia(editor, image.id, { name: "share", altEn: "AC technician", altHi: "AC टेक्नीशियन" });
    await saveBlockDraft(editor, { page: PAGE, type: "seo", content: seo({ imageId: image.id }), loaded: first.updatedAt });
    // Other block types on a service page stay free-form and don't block the publish.
    await saveBlockDraft(editor, { page: PAGE, type: "hero", content: { sort: 1, visible: true, data: { titleEn: "only English" } }, loaded: null });
    expect(await publishBlocks(editor, PAGE)).toEqual({ count: 2, tag: `cms:${PAGE}` });

    expect(await getServiceSeo(SLUG, "en")).toEqual({ title: SEO.titleEn, description: SEO.descriptionEn, imageId: image.id });
    expect(await getServiceSeo(SLUG, "hi")).toEqual({ title: SEO.titleHi, description: SEO.descriptionHi, imageId: image.id });
    expect(await getServiceSeo(`${SLUG}-none`, "en")).toEqual({ title: "", description: "", imageId: "" });
    expect((await listServiceSeoForAdmin(editor)).find((s) => s.slug === SLUG)).toMatchObject({ status: "published", data: { imageId: image.id } });
  });
});

/** A tiny valid WebP header (VP8X) the media library accepts. */
function webp(width = 120, height = 63): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  return Uint8Array.from([
    ...[..."RIFF"].map((c) => c.charCodeAt(0)),
    0, 0, 0, 0,
    ...[..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
    10, 0, 0, 0,
    0, 0, 0, 0,
    w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff,
    h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff,
  ]);
}
