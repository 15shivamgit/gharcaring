import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, analyticsEvents, cmsPopups, cmsSettings } from "@/lib/db/schema";
import { loadAnnouncementForAdmin, readAnnouncement } from "@/lib/data/announcement";
import { listPopupsForAdmin, readPopups } from "@/lib/data/popups";
import { mediaUsage } from "@/lib/data/cms";
import { saveAnnouncement } from "@/lib/services/announcement";
import { deletePopup, savePopup } from "@/lib/services/popups";
import { saveSiteSettings } from "@/lib/services/site-settings";
import { deleteMedia, updateMedia, uploadMedia } from "@/lib/services/media";
import { popupForCity } from "@/lib/cms/popups";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, deleteTestUsers } from "./helpers";

// AC-T22 (09 §7.12–7.13 "How AC-T22 builds it"): the announcement bar (cms.publish, lock, own lines
// in both languages, derived lines only when their value is known); popups (draft vs publish
// rights, the publish checks incl. one live popup per audience, the lock, the audit, the picture as
// a media use, the cache until the next start / end, clicks); the tracking IDs in site settings.

const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: false }) }));
const { getAnnouncement, getPopup, getSiteSettings } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const MIN = 60_000;
const ahead = (minutes: number) => new Date(Date.now() + minutes * MIN).toISOString();
const RAND = Math.random().toString(36).slice(2, 8);
const KEYS = ["announcement", "tracking"];

let editor: Actor;
let drafter: Actor;
let agent: Actor;
let savedPopups: (typeof cmsPopups.$inferSelect)[] = [];
let savedSettings: (typeof cmsSettings.$inferSelect)[] = [];
let picture: string;
let noAlt: string;

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

function webp(width: number, height: number): Uint8Array {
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

const popup = (extra: Record<string, unknown> = {}) => ({
  audience: "visitors",
  cities: [],
  titleEn: "Winter offer",
  titleHi: "सर्दी ऑफ़र",
  bodyEn: "{{warranty_days}}-day warranty on geyser repairs",
  bodyHi: "गीज़र रिपेयर पर {{warranty_days}} दिन की वारंटी",
  imageAssetId: null,
  ctaLabelEn: "Book now",
  ctaLabelHi: "अभी बुक करें",
  link: "/services/geyser-repair",
  trigger: "delay",
  startsAt: null,
  endsAt: null,
  isPublished: false,
  loaded: null,
  ...extra,
});

const audit = (action: string, id?: string) =>
  db
    .select()
    .from(adminAuditLog)
    .where(id ? and(eq(adminAuditLog.action, action), eq(adminAuditLog.targetId, id)) : and(eq(adminAuditLog.action, action), eq(adminAuditLog.adminId, editor.userId)));

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  users.push(editor.userId, agent.userId);
  drafter = { ...editor, staff: { ...editor.staff!, permissions: editor.staff!.permissions.filter((p) => p !== "cms.publish") } };
  // Site-wide rows: keep what was there and put it back afterwards.
  savedPopups = await db.select().from(cmsPopups);
  await db.delete(cmsPopups);
  savedSettings = await db.select().from(cmsSettings).where(inArray(cmsSettings.key, KEYS));
  await db.delete(cmsSettings).where(inArray(cmsSettings.key, KEYS));
  picture = (await uploadMedia(editor, webp(800, 400), `Popup ${RAND}.webp`)).id;
  await updateMedia(editor, picture, { name: `Popup ${RAND}`, altEn: "A geyser on a bathroom wall", altHi: "बाथरूम की दीवार पर गीज़र" });
  noAlt = (await uploadMedia(editor, webp(800, 400), `Popup no alt ${RAND}.webp`)).id;
});

afterAll(async () => {
  await db.delete(cmsPopups);
  if (savedPopups.length) await db.insert(cmsPopups).values(savedPopups);
  await db.delete(cmsSettings).where(inArray(cmsSettings.key, KEYS));
  if (savedSettings.length) await db.insert(cmsSettings).values(savedSettings);
  await deleteTestUsers(users);
  await closeDb();
});

describe("announcement bar", () => {
  const line = (extra: Record<string, unknown> = {}) => ({ id: "l1", en: "{{warranty_days}}-day warranty on every repair", hi: "हर रिपेयर पर {{warranty_days}} दिन की वारंटी", link: "/services/geyser-repair", ...extra });

  it("needs cms.publish; both languages and clean tokens; the lock; audited only when it changes", async () => {
    expect(await loadAnnouncementForAdmin(drafter)).toEqual({ value: { lines: [], derived: [] }, loaded: null });
    await expectCode(loadAnnouncementForAdmin(agent), "FORBIDDEN");
    await expectCode(saveAnnouncement(drafter, { value: { lines: [line()], derived: [] }, loaded: null }), "FORBIDDEN");
    await expectCode(saveAnnouncement(agent, { value: { lines: [line()], derived: [] }, loaded: null }), "FORBIDDEN");
    await expectCode(saveAnnouncement(editor, { value: { lines: [line()], derived: [] }, loaded: "nope" }), "VALIDATION", "loaded");
    await expectCode(saveAnnouncement(editor, { value: { lines: [line({ link: "javascript:alert(1)" })], derived: [] }, loaded: null }), "VALIDATION");
    const six = ["a", "b", "c", "d"].map((id) => line({ id }));
    await expectCode(saveAnnouncement(editor, { value: { lines: six, derived: ["cities", "fee"] }, loaded: null }), "VALIDATION", "lines: tooMany");
    await expectCode(
      saveAnnouncement(editor, { value: { lines: [line({ en: "" }), line({ id: "l2", en: "{{nope}}", hi: "[OWNER: phone] पर कॉल करें" })], derived: [] }, loaded: null }),
      "CONTENT_INCOMPLETE",
      "lines.0.en,lines.1.tokensEn,lines.1.placeholdersHi",
    );

    const value = { lines: [line(), line({ id: "l2", en: "  Open on Sundays  ", hi: "रविवार को भी खुला", link: "" })], derived: ["fee"] };
    const first = await saveAnnouncement(editor, { value, loaded: null });
    expect(first.changed).toBe(true);
    const stored = await readAnnouncement();
    expect(stored.value.lines[1]).toEqual({ id: "l2", en: "Open on Sundays", hi: "रविवार को भी खुला", link: null });
    expect(stored.updatedAt!.toISOString()).toBe(first.updatedAt);

    // Saved meanwhile (or a first save racing another): nothing is written.
    await expectCode(saveAnnouncement(editor, { value: { lines: [], derived: [] }, loaded: null }), "CONTENT_CHANGED");
    await expectCode(saveAnnouncement(editor, { value: { lines: [], derived: [] }, loaded: "2026-01-01T00:00:00.000Z" }), "CONTENT_CHANGED");
    expect(await saveAnnouncement(editor, { value, loaded: first.updatedAt })).toEqual({ updatedAt: first.updatedAt, changed: false });

    const audits = await audit("cms.announcement");
    expect(audits).toHaveLength(1);
    expect(audits[0]!.payload).toMatchObject({ before: null, after: { derived: ["fee"] } });
    expect((await loadAnnouncementForAdmin(editor)).loaded).toBe(first.updatedAt);
  });

  it("the site gets plain lines in its language; a derived line only once its value is known", async () => {
    cache.cacheTag.mockClear();
    const en = await getAnnouncement("en");
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:announcement", "settings", expect.any(String), "cms:settings");
    expect(en[0]).toEqual({ key: "l1", text: expect.stringMatching(/^\d+-day warranty on every repair$/), href: "/en/services/geyser-repair", external: false });
    expect(en[1]).toEqual({ key: "l2", text: "Open on Sundays", href: null, external: false });
    // The fee line: there when the catalog has an active service, never half-filled.
    expect(en.slice(2).every((l) => l.key === "derived-fee" && /^Inspection from ₹/.test(l.text))).toBe(true);
    const hi = await getAnnouncement("hi");
    expect(hi[0]!.text).toMatch(/^हर रिपेयर पर \d+ दिन की वारंटी$/);
    expect(hi[0]!.href).toBe("/hi/services/geyser-repair");
    expect(hi.every((l) => !l.text.includes("{{"))).toBe(true);
  });
});

describe("popups", () => {
  it("a draft needs cms.edit; publishing checks it and needs cms.publish; one live per audience; lock; audit", async () => {
    await expectCode(savePopup(agent, popup()), "FORBIDDEN");
    await expectCode(savePopup(editor, popup({ cities: ["patna"] })), "VALIDATION"); // visitors: no cities
    await expectCode(savePopup(editor, popup({ link: "javascript:alert(1)" })), "VALIDATION");
    await expectCode(savePopup(editor, popup({ imageAssetId: "01934567-0000-7000-8000-0000000000aa" })), "VALIDATION", "imageAssetId");

    const draft = await savePopup(drafter, popup({ titleHi: "", imageAssetId: noAlt }));
    expect(draft.tag).toBeNull();
    expect((await db.select().from(cmsPopups).where(eq(cmsPopups.id, draft.id)))[0]).toMatchObject({ isPublished: false, trigger: "delay", updatedBy: editor.userId });
    expect(await readPopups("visitors")).toEqual([]);

    await expectCode(savePopup(drafter, popup({ id: draft.id, loaded: draft.updatedAt, isPublished: true })), "FORBIDDEN");
    await expectCode(savePopup(editor, popup({ id: draft.id, loaded: draft.updatedAt, titleHi: "", imageAssetId: noAlt, endsAt: ahead(-1), isPublished: true })), "CONTENT_INCOMPLETE", "titleHi,imageAlt,window");
    await expectCode(savePopup(editor, popup({ id: draft.id, loaded: draft.updatedAt, link: "", isPublished: true })), "CONTENT_INCOMPLETE", "ctaEn,ctaHi");
    await expectCode(savePopup(editor, popup({ id: draft.id, loaded: draft.updatedAt, bodyEn: "{{nope}} [OWNER: phone]", isPublished: true })), "CONTENT_INCOMPLETE", "tokensEn,placeholdersEn");

    const live = await savePopup(editor, popup({ id: draft.id, loaded: draft.updatedAt, imageAssetId: picture, endsAt: ahead(30), isPublished: true }));
    expect(live.tag).toBe("cms:popups");
    expect((await readPopups("visitors")).map((p) => p.id)).toEqual([draft.id]);

    // Another visitors popup at the same time is refused; after this one ends it may be scheduled;
    // a customers popup is its own audience.
    await expectCode(savePopup(editor, popup({ titleEn: "Clash", isPublished: true })), "CONTENT_INCOMPLETE", "overlap");
    await expectCode(savePopup(editor, popup({ titleEn: "Clash", startsAt: ahead(20), isPublished: true })), "CONTENT_INCOMPLETE", "overlap");
    const next = await savePopup(editor, popup({ titleEn: "Next", startsAt: ahead(60), isPublished: true, trigger: "scroll" }));
    const customers = await savePopup(editor, popup({ audience: "customers", cities: ["begusarai"], titleEn: "For Begusarai", isPublished: true }));
    expect(customers.tag).toBe("cms:popups");

    // Lock, and a live popup needs cms.publish to change or delete.
    await expectCode(savePopup(editor, popup({ id: draft.id, loaded: draft.updatedAt })), "CONTENT_CHANGED");
    await expectCode(savePopup(editor, popup({ id: draft.id, loaded: null })), "CONTENT_CHANGED");
    await expectCode(savePopup(drafter, popup({ id: next.id, loaded: next.updatedAt, titleEn: "Changed" })), "FORBIDDEN");
    await expectCode(deletePopup(drafter, next.id), "FORBIDDEN");

    const updates = await audit("cms.popup_update", draft.id);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.payload).toMatchObject({ before: expect.objectContaining({ isPublished: false, titleHi: "", imageAssetId: noAlt }), after: expect.objectContaining({ isPublished: true, imageAssetId: picture }) });
    expect(await audit("cms.popup_create", draft.id)).toHaveLength(1);

    // A draft is deleted without publish rights; unknown ids are not found.
    const spare = await savePopup(drafter, popup({ titleEn: "Spare" }));
    expect(await deletePopup(drafter, spare.id)).toEqual({ tag: null });
    expect(await audit("cms.popup_delete", spare.id)).toHaveLength(1);
    await expectCode(deletePopup(editor, spare.id), "NOT_FOUND");
    await expectCode(deletePopup(editor, "nope"), "NOT_FOUND");
    await expectCode(savePopup(editor, popup({ id: spare.id, loaded: spare.updatedAt })), "NOT_FOUND");
    await expectCode(listPopupsForAdmin(agent), "FORBIDDEN");
  });

  it("the page gets the live one in its language, cached until the next start or end; customers by city", async () => {
    cache.cacheLife.mockClear();
    cache.cacheTag.mockClear();
    const en = await getPopup("visitors", "en");
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:popups", "cms:media", "settings", expect.any(String), "cms:settings");
    expect(en).toMatchObject({
      audience: "visitors",
      trigger: "delay",
      title: "Winter offer",
      body: expect.stringMatching(/^\d+-day warranty on geyser repairs$/),
      image: { src: `/api/files/${picture}`, width: 800, height: 400, alt: "A geyser on a bathroom wall" },
      cta: { label: "Book now", href: "/en/services/geyser-repair", external: false },
    });
    // The nearest edge: the live one ends in 30 minutes.
    // (the token values' own "settings" profile is a string; the popup's is the object)
    const life = cache.cacheLife.mock.calls.map((c) => c[0]).find((p) => typeof p === "object") as { revalidate: number; expire: number };
    expect(life.revalidate).toBeGreaterThan(1740);
    expect(life.revalidate).toBeLessThanOrEqual(1800);
    expect(life.expire).toBe(86_400);
    expect(await getPopup("visitors", "hi")).toMatchObject({ title: "सर्दी ऑफ़र", image: { alt: "बाथरूम की दीवार पर गीज़र" }, cta: { href: "/hi/services/geyser-repair" } });

    const customers = await getPopup("customers", "en");
    expect(customers).toMatchObject({ title: "For Begusarai", cities: ["begusarai"], image: null });
    expect(popupForCity(customers, "begusarai")).toBe(customers);
    expect(popupForCity(customers, "patna")).toBeNull();
    expect(popupForCity(customers, null)).toBeNull();
  });

  it("its picture is a media use (live while published) and can't be deleted", async () => {
    expect((await mediaUsage([picture])).get(picture)).toEqual([{ kind: "popup", name: "Winter offer", live: true }]);
    await expectCode(deleteMedia(editor, picture), "MEDIA_IN_USE");
  });

  it("the admin list: every popup with its state and its clicks in the last 30 days", async () => {
    const list = await listPopupsForAdmin(editor);
    const state = Object.fromEntries(list.map((p) => [p.titleEn, p.state]));
    expect(state).toEqual({ "Winter offer": "live", Next: "scheduled", "For Begusarai": "live" });
    const id = list.find((p) => p.titleEn === "Winter offer")!.id;
    await db.insert(analyticsEvents).values([
      { anonId: "anon-popup-test-0001", event: "popup_clicked", props: { popup: id, surface: "visitors" } },
      { anonId: "anon-popup-test-0002", event: "popup_clicked", props: { popup: id, surface: "visitors" } },
      { anonId: "anon-popup-test-0003", event: "popup_clicked", props: { popup: id, surface: "visitors" }, createdAt: new Date(Date.now() - 31 * 86_400_000) },
      { anonId: "anon-popup-test-0004", event: "page_view", props: { popup: id } },
    ]);
    try {
      const counted = await listPopupsForAdmin(editor);
      expect(counted.find((p) => p.id === id)!.clicks).toBe(2);
      expect(counted.find((p) => p.titleEn === "Next")).toMatchObject({ clicks: 0, startsAt: expect.any(String), endsAt: null, trigger: "scroll" });
    } finally {
      await db.delete(analyticsEvents).where(like(analyticsEvents.anonId, "anon-popup-test-%"));
    }
  });
});

describe("tracking tags (site settings)", () => {
  it("saves the IDs in their exact shape and the site gets them", async () => {
    await expectCode(saveSiteSettings(editor, { values: { tracking: { ga4: "UA-1234", metaPixel: "", googleAds: "" } }, loaded: { tracking: null } }), "VALIDATION");
    await expectCode(saveSiteSettings(editor, { values: { tracking: { ga4: "", metaPixel: "12ab", googleAds: "" } }, loaded: { tracking: null } }), "VALIDATION");
    expect((await getSiteSettings("en")).tracking).toEqual({ ga4: "", metaPixel: "", googleAds: "" });
    const saved = await saveSiteSettings(editor, { values: { tracking: { ga4: " g-ab12cd34 ", metaPixel: "1234567890123", googleAds: "aw-1234567" } }, loaded: { tracking: null } });
    expect(saved.changed).toEqual(["tracking"]);
    expect((await getSiteSettings("hi")).tracking).toEqual({ ga4: "G-AB12CD34", metaPixel: "1234567890123", googleAds: "AW-1234567" });
  });
});
