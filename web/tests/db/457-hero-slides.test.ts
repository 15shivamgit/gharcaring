import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, cmsHeroSlides } from "@/lib/db/schema";
import { listHeroSlidesForAdmin, readHeroSlides } from "@/lib/data/hero-slides";
import { mediaUsage } from "@/lib/data/cms";
import { deleteHeroSlide, reorderHeroSlides, saveHeroSlide } from "@/lib/services/hero-slides";
import { deleteMedia, updateMedia, uploadMedia } from "@/lib/services/media";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, deleteTestUsers } from "./helpers";

// AC-T18 (09 §7.3 "How AC-T18 builds it"): draft vs publish rights, the publish checks, the lock,
// the audit; the order (a stale list is refused, moving a live slide needs cms.publish); the
// images count as media uses; the page shows the first four live slides, cached until the next
// start / end.

const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: false }) }));
const { getHeroSlides } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const MIN = 60_000;
const ahead = (minutes: number) => new Date(Date.now() + minutes * MIN).toISOString();
const RAND = Math.random().toString(36).slice(2, 8);

let editor: Actor;
let drafter: Actor;
let agent: Actor;
let saved: (typeof cmsHeroSlides.$inferSelect)[] = [];
let desktop: string;
let phone: string;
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

const slide = (extra: Record<string, unknown> = {}) => ({
  titleEn: "{{warranty_days}}-day warranty on AC service",
  titleHi: "AC सर्विस पर {{warranty_days}} दिन की वारंटी",
  subtitleEn: "",
  subtitleHi: "",
  ctaLabelEn: "Book now",
  ctaLabelHi: "अभी बुक करें",
  link: "/services/ac-repair",
  desktopAssetId: desktop,
  mobileAssetId: null,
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

const order = async () => (await db.select({ id: cmsHeroSlides.id, sort: cmsHeroSlides.sort }).from(cmsHeroSlides).orderBy(asc(cmsHeroSlides.sort))).map((r) => r.id);

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  users.push(editor.userId, agent.userId);
  drafter = { ...editor, staff: { ...editor.staff!, permissions: editor.staff!.permissions.filter((p) => p !== "cms.publish") } };
  // The table is site-wide: keep what was there and put it back afterwards.
  saved = await db.select().from(cmsHeroSlides);
  await db.delete(cmsHeroSlides);
  desktop = (await uploadMedia(editor, webp(1600, 900), `Slide ${RAND}.webp`)).id;
  await updateMedia(editor, desktop, { name: `Slide ${RAND}`, altEn: "A technician servicing an AC", altHi: "AC की सर्विस करता तकनीशियन" });
  phone = (await uploadMedia(editor, webp(600, 800), `Slide phone ${RAND}.webp`)).id;
  noAlt = (await uploadMedia(editor, webp(800, 600), `No alt ${RAND}.webp`)).id;
});

afterAll(async () => {
  await db.delete(cmsHeroSlides);
  if (saved.length) await db.insert(cmsHeroSlides).values(saved);
  await deleteTestUsers(users);
  await closeDb();
});

describe("saving", () => {
  it("a draft needs cms.edit; publishing checks it and needs cms.publish; the lock; the audit", async () => {
    await expectCode(saveHeroSlide(agent, slide()), "FORBIDDEN");
    await expectCode(saveHeroSlide(editor, slide({ link: "javascript:alert(1)" })), "VALIDATION");
    await expectCode(saveHeroSlide(editor, slide({ desktopAssetId: "01934567-0000-7000-8000-0000000000aa" })), "VALIDATION", "desktopAssetId");
    await expectCode(saveHeroSlide(editor, slide({ mobileAssetId: "01934567-0000-7000-8000-0000000000aa" })), "VALIDATION", "mobileAssetId");

    const draft = await saveHeroSlide(drafter, slide({ titleHi: "", desktopAssetId: null }));
    expect(draft.tag).toBeNull();
    const [row] = await db.select().from(cmsHeroSlides).where(eq(cmsHeroSlides.id, draft.id));
    expect(row).toMatchObject({ sort: 0, isPublished: false, link: "/services/ac-repair", updatedBy: editor.userId });
    const second = await saveHeroSlide(drafter, slide({ link: "" }));
    expect((await db.select().from(cmsHeroSlides).where(eq(cmsHeroSlides.id, second.id)))[0]).toMatchObject({ sort: 1, link: null });

    await expectCode(saveHeroSlide(drafter, slide({ id: draft.id, loaded: draft.updatedAt, isPublished: true })), "FORBIDDEN");
    await expectCode(saveHeroSlide(editor, slide({ id: draft.id, loaded: draft.updatedAt, titleHi: "", desktopAssetId: null, isPublished: true })), "CONTENT_INCOMPLETE", "titleHi,desktopImage");
    await expectCode(
      saveHeroSlide(editor, slide({ id: draft.id, loaded: draft.updatedAt, titleEn: "{{nope}} [OWNER: offer]", subtitleEn: "Only English", desktopAssetId: noAlt, endsAt: ahead(-1), isPublished: true })),
      "CONTENT_INCOMPLETE",
      "subtitle,tokensEn,placeholdersEn,desktopAlt,window",
    );

    const live = await saveHeroSlide(editor, slide({ id: draft.id, loaded: draft.updatedAt, mobileAssetId: phone, isPublished: true }));
    expect(live.tag).toBe("cms:hero-slides");
    expect((await readHeroSlides()).map((s) => s.id)).toEqual([draft.id, second.id]);

    // The lock, and a live slide needs cms.publish to change or delete.
    await expectCode(saveHeroSlide(editor, slide({ id: draft.id, loaded: draft.updatedAt })), "CONTENT_CHANGED");
    await expectCode(saveHeroSlide(editor, slide({ id: draft.id, loaded: null })), "CONTENT_CHANGED");
    await expectCode(saveHeroSlide(drafter, slide({ id: draft.id, loaded: live.updatedAt })), "FORBIDDEN");
    await expectCode(deleteHeroSlide(drafter, draft.id), "FORBIDDEN");

    const updates = await audit("cms.slide_update", draft.id);
    expect(updates).toHaveLength(1);
    expect(updates[0]!.payload).toMatchObject({ before: expect.objectContaining({ isPublished: false, titleHi: "" }), after: expect.objectContaining({ isPublished: true, mobileAssetId: phone }) });
    expect(await audit("cms.slide_create", draft.id)).toHaveLength(1);

    // The draft is deleted without publish rights; unknown ids are not found.
    expect(await deleteHeroSlide(drafter, second.id)).toEqual({ tag: null });
    expect(await audit("cms.slide_delete", second.id)).toHaveLength(1);
    await expectCode(deleteHeroSlide(editor, second.id), "NOT_FOUND");
    await expectCode(deleteHeroSlide(editor, "nope"), "NOT_FOUND");
    await expectCode(saveHeroSlide(editor, slide({ id: second.id, loaded: second.updatedAt })), "NOT_FOUND");
    await expectCode(listHeroSlidesForAdmin(agent), "FORBIDDEN");
  });

  it("its images are media uses (live while published) and can't be deleted", async () => {
    const [first] = await readHeroSlides();
    const usage = await mediaUsage([desktop, phone, noAlt]);
    expect(usage.get(desktop)).toEqual([{ kind: "slide", name: "{{warranty_days}}-day warranty on AC service", live: true }]);
    expect(usage.get(phone)).toEqual([{ kind: "slide", name: "{{warranty_days}}-day warranty on AC service", live: true }]);
    expect(usage.get(noAlt)).toEqual([]);
    await expectCode(deleteMedia(editor, phone), "MEDIA_IN_USE");

    const off = await saveHeroSlide(editor, slide({ id: first!.id, loaded: first!.updatedAt.toISOString(), titleEn: "", mobileAssetId: phone }));
    expect(off.tag).toBe("cms:hero-slides");
    expect((await mediaUsage([phone])).get(phone)).toEqual([{ kind: "slide", name: "—", live: false }]);
    await expectCode(deleteMedia(editor, phone), "MEDIA_IN_USE");
    expect(await deleteHeroSlide(editor, first!.id)).toEqual({ tag: null });
  });
});

describe("order and showing", () => {
  it("reorders by the full list; a stale list is refused; moving a live slide needs cms.publish", async () => {
    const make = async (title: string, extra: Record<string, unknown> = {}) => (await saveHeroSlide(editor, slide({ titleEn: title, ...extra }))).id;
    const a = await make("A", { isPublished: true });
    const b = await make("B", { isPublished: true });
    const draft = await make("Draft");
    expect(await order()).toEqual([a, b, draft]);

    await expectCode(reorderHeroSlides(editor, [a, a, b]), "VALIDATION", "order");
    await expectCode(reorderHeroSlides(agent, [a, b, draft]), "FORBIDDEN");
    await expectCode(reorderHeroSlides(editor, [a, b]), "CONTENT_CHANGED");
    await expectCode(reorderHeroSlides(editor, [a, b, "01934567-0000-7000-8000-0000000000aa"]), "CONTENT_CHANGED");
    expect(await reorderHeroSlides(drafter, [a, b, draft])).toEqual({ tag: null });
    expect(await audit("cms.slide_reorder")).toHaveLength(0);

    // A draft moving between live slides keeps their order: no publish rights, nothing live changes.
    expect(await reorderHeroSlides(drafter, [draft, a, b])).toEqual({ tag: null });
    expect(await order()).toEqual([draft, a, b]);
    await expectCode(reorderHeroSlides(drafter, [draft, b, a]), "FORBIDDEN");
    expect(await reorderHeroSlides(editor, [b, draft, a])).toEqual({ tag: "cms:hero-slides" });
    expect((await db.select({ id: cmsHeroSlides.id, sort: cmsHeroSlides.sort }).from(cmsHeroSlides).orderBy(asc(cmsHeroSlides.sort))).map((r) => r.sort)).toEqual([0, 1, 2]);
    expect(await order()).toEqual([b, draft, a]);
    const moves = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.action, "cms.slide_reorder"), eq(adminAuditLog.adminId, editor.userId)));
    expect(moves.map((m) => m.payload)).toContainEqual({ before: [draft, a, b], after: [b, draft, a] });
  });

  it("the page: the first four live slides in order, in its language, cached until the next start or end", async () => {
    const make = async (title: string, extra: Record<string, unknown> = {}) => (await saveHeroSlide(editor, slide({ titleEn: title, isPublished: true, ...extra }))).id;
    await make("C");
    await make("D", { startsAt: ahead(30) });
    await make("E", { endsAt: ahead(10), mobileAssetId: phone, link: "https://example.org/offer" });
    await make("F");

    cache.cacheLife.mockClear();
    const en = await getHeroSlides("en");
    expect(en.map((s) => s.title)).toEqual(["B", "A", "C", "E"]);
    expect(en[0]).toMatchObject({ cta: "Book now", href: "/en/services/ac-repair", external: false, desktop: { id: desktop, width: 1600, height: 900, alt: "A technician servicing an AC" }, mobile: null });
    expect(en[3]).toMatchObject({ href: "https://example.org/offer", external: true, mobile: { id: phone, width: 600, height: 800 } });
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:hero-slides", "cms:media", "settings", expect.any(String), "cms:settings");
    const life = cache.cacheLife.mock.calls.at(-1)![0] as { revalidate: number; expire: number };
    expect(life.revalidate).toBeGreaterThan(540);
    expect(life.revalidate).toBeLessThanOrEqual(600);
    const hi = await getHeroSlides("hi");
    expect(hi[0]).toMatchObject({ title: expect.stringMatching(/^AC सर्विस पर \d+ दिन की वारंटी$/), cta: "अभी बुक करें", href: "/hi/services/ac-repair" });
    expect(hi[0]!.desktop.alt).toBe("AC की सर्विस करता तकनीशियन");

    const list = await listHeroSlidesForAdmin(editor);
    const by = Object.fromEntries(list.map((s) => [s.titleEn, s]));
    expect(by.Draft).toMatchObject({ state: "draft", hidden: false });
    expect(by.D).toMatchObject({ state: "scheduled", hidden: false });
    expect(by.F).toMatchObject({ state: "live", hidden: true });
    expect(by.E).toMatchObject({ state: "live", hidden: false });
  });
});
