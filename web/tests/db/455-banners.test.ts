import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, analyticsEvents, cmsBanners, mechanics } from "@/lib/db/schema";
import { bannerCityFor, bannerCounts, listBannersForAdmin, readBanners } from "@/lib/data/banners";
import { createAddress } from "@/lib/data/addresses";
import { deleteBanner, saveBanner } from "@/lib/services/banners";
import { forCity } from "@/lib/cms/banners";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T13 (09 §7.3 "How AC-T13 builds it"): draft vs publish rights, the publish checks, the lock,
// the audit; a placement's live banners in order and only inside their window; the cache lives
// until the next start / end; customers by default address, partners by base city; clicks.

const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: false }) }));
const { getBanners } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const MIN = 60_000;
const ahead = (minutes: number) => new Date(Date.now() + minutes * MIN).toISOString();

let editor: Actor;
let drafter: Actor;
let agent: Actor;
let saved: (typeof cmsBanners.$inferSelect)[] = [];

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

const banner = (extra: Record<string, unknown> = {}) => ({
  placement: "app_home",
  messageEn: "Winter offer: {{warranty_days}}-day warranty",
  messageHi: "सर्दी ऑफ़र: {{warranty_days}} दिन की वारंटी",
  link: "/services/geyser-repair",
  style: "offer",
  cities: ["begusarai"],
  startsAt: null,
  endsAt: null,
  priority: 5,
  isPublished: false,
  loaded: null,
  ...extra,
});

const audit = (action: string, id: string) =>
  db
    .select()
    .from(adminAuditLog)
    .where(and(eq(adminAuditLog.action, action), eq(adminAuditLog.targetId, id)));

beforeAll(async () => {
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  users.push(editor.userId, agent.userId);
  drafter = { ...editor, staff: { ...editor.staff!, permissions: editor.staff!.permissions.filter((p) => p !== "cms.publish") } };
  // The table is site-wide: keep what was there and put it back afterwards.
  saved = await db.select().from(cmsBanners);
  await db.delete(cmsBanners);
});

afterAll(async () => {
  await db.delete(cmsBanners);
  if (saved.length) await db.insert(cmsBanners).values(saved);
  await deleteTestUsers(users);
  await closeDb();
});

describe("saving", () => {
  it("a draft needs cms.edit; publishing checks it and needs cms.publish; the audience follows the place", async () => {
    await expectCode(saveBanner(agent, banner()), "FORBIDDEN");
    await expectCode(saveBanner(editor, banner({ link: "javascript:alert(1)" })), "VALIDATION");
    await expectCode(saveBanner(editor, banner({ placement: "site_top" })), "VALIDATION"); // site top: no cities

    const draft = await saveBanner(drafter, banner({ messageHi: "", placement: "partner_home" }));
    expect(draft.tag).toBeNull();
    const [row] = await db.select().from(cmsBanners).where(eq(cmsBanners.id, draft.id));
    expect(row).toMatchObject({ audience: "partners", isPublished: false, cities: ["begusarai"], updatedBy: editor.userId });
    expect(await readBanners("partner_home")).toEqual([]);

    await expectCode(saveBanner(drafter, banner({ id: draft.id, loaded: draft.updatedAt, isPublished: true })), "FORBIDDEN");
    await expectCode(saveBanner(editor, banner({ id: draft.id, loaded: draft.updatedAt, messageHi: "", isPublished: true })), "CONTENT_INCOMPLETE", "messageHi");
    await expectCode(
      saveBanner(editor, banner({ id: draft.id, loaded: draft.updatedAt, messageEn: "{{nope}} [OWNER: phone]", endsAt: ahead(-1), isPublished: true })),
      "CONTENT_INCOMPLETE",
      "tokensEn,placeholdersEn,window",
    );
    await expectCode(saveBanner(editor, banner({ id: draft.id, loaded: draft.updatedAt, startsAt: ahead(60), endsAt: ahead(30), isPublished: true })), "CONTENT_INCOMPLETE", "window");

    const live = await saveBanner(editor, banner({ id: draft.id, loaded: draft.updatedAt, placement: "booking_flow", isPublished: true }));
    expect(live.tag).toBe("cms:banners");
    expect((await db.select({ audience: cmsBanners.audience }).from(cmsBanners).where(eq(cmsBanners.id, draft.id)))[0]!.audience).toBe("customers");
    expect((await readBanners("booking_flow")).map((b) => b.id)).toEqual([draft.id]);

    // Lock, and a live banner needs cms.publish to change or delete.
    await expectCode(saveBanner(editor, banner({ id: draft.id, loaded: draft.updatedAt })), "CONTENT_CHANGED");
    await expectCode(saveBanner(editor, banner({ id: draft.id, loaded: null })), "CONTENT_CHANGED");
    await expectCode(saveBanner(drafter, banner({ id: draft.id, loaded: live.updatedAt })), "FORBIDDEN");
    await expectCode(deleteBanner(drafter, draft.id), "FORBIDDEN");
    const off = await saveBanner(editor, banner({ id: draft.id, loaded: live.updatedAt, placement: "booking_flow" }));
    expect(off.tag).toBe("cms:banners");
    expect(await readBanners("booking_flow")).toEqual([]);
    expect(await deleteBanner(drafter, draft.id)).toEqual({ tag: null });

    const updates = await audit("cms.banner_update", draft.id);
    expect(updates).toHaveLength(2);
    expect(updates.map((a) => a.payload)).toContainEqual(expect.objectContaining({ before: expect.objectContaining({ isPublished: false, placement: "partner_home" }), after: expect.objectContaining({ isPublished: true }) }));
    expect(await audit("cms.banner_create", draft.id)).toHaveLength(1);
    expect(await audit("cms.banner_delete", draft.id)).toHaveLength(1);

    await expectCode(deleteBanner(editor, draft.id), "NOT_FOUND");
    await expectCode(deleteBanner(editor, "nope"), "NOT_FOUND");
    await expectCode(saveBanner(editor, banner({ id: draft.id, loaded: off.updatedAt })), "NOT_FOUND");
    await expectCode(listBannersForAdmin(agent), "FORBIDDEN");
    await expectCode(bannerCounts(agent), "FORBIDDEN");
  });
});

describe("showing", () => {
  it("live ones in their window, best first, cached until the next start or end; cities per visitor", async () => {
    const make = async (extra: Record<string, unknown>) => (await saveBanner(editor, banner({ isPublished: true, ...extra }))).id;
    const top = await make({ messageEn: "Top {{warranty_days}}", priority: 9, cities: [] });
    const bgs = await make({ messageEn: "Begusarai only", priority: 7 });
    const later = await make({ messageEn: "Later", priority: 9, startsAt: ahead(30) });
    const ending = await make({ messageEn: "Ending", priority: 3, cities: ["patna"], endsAt: ahead(10) });
    await saveBanner(editor, banner({ messageEn: "Draft", priority: 9 }));
    // Ended a minute ago (written straight in: a publish refuses a past end).
    await db.insert(cmsBanners).values({ id: "01934567-0000-7000-8000-0000000000e1", placement: "app_home", messageEn: "Ended", messageHi: "ख़त्म", style: "info", audience: "customers", cities: [], endsAt: new Date(Date.now() - MIN), isPublished: true, updatedBy: editor.userId });

    cache.cacheLife.mockClear();
    const en = await getBanners("app_home", "en");
    expect(en.map((b) => b.id)).toEqual([top, bgs, ending]);
    expect(en[0]).toMatchObject({ message: expect.stringMatching(/^Top \d+$/), href: "/en/services/geyser-repair", external: false, style: "offer", cities: [] });
    expect(cache.cacheTag).toHaveBeenCalledWith("cms:banners", "settings", expect.any(String), "cms:settings");
    // The nearest edge is "Ending" in 10 minutes.
    const life = cache.cacheLife.mock.calls.at(-1)![0] as { revalidate: number; expire: number };
    expect(life.revalidate).toBeGreaterThan(540);
    expect(life.revalidate).toBeLessThanOrEqual(600);
    expect(life.expire).toBe(86_400);
    expect((await getBanners("app_home", "hi"))[1]).toMatchObject({ message: expect.stringMatching(/^सर्दी ऑफ़र: \d+ दिन की वारंटी$/), href: "/hi/services/geyser-repair" });
    expect(await getBanners("site_top", "en")).toEqual([]);

    expect(forCity(en, "begusarai").map((b) => b.id)).toEqual([top, bgs]);
    expect(forCity(en, "patna").map((b) => b.id)).toEqual([top, ending]);
    expect(forCity(en, null).map((b) => b.id)).toEqual([top]);

    // Admin list: every banner with its state; the dashboard counts.
    const list = await listBannersForAdmin(editor);
    const state = Object.fromEntries(list.map((b) => [b.messageEn || b.id, b.state]));
    expect(state).toMatchObject({ "Top {{warranty_days}}": "live", "Begusarai only": "live", Later: "scheduled", Ending: "live", Draft: "draft", Ended: "ended" });
    expect(await bannerCounts(editor)).toEqual({ live: 3, scheduled: 1 });
    expect(list.find((b) => b.id === later)).toMatchObject({ startsAt: expect.any(String), endsAt: null, clicks: 0 });
  });

  it("clicks in the last 30 days are counted per banner", async () => {
    const [first] = await listBannersForAdmin(editor);
    const id = first!.id;
    await db.insert(analyticsEvents).values([
      { anonId: "anon-banner-test-0001", event: "banner_clicked", props: { banner: id, surface: "app_home" } },
      { anonId: "anon-banner-test-0002", event: "banner_clicked", props: { banner: id, surface: "app_home" } },
      { anonId: "anon-banner-test-0003", event: "banner_clicked", props: { banner: id, surface: "app_home" }, createdAt: new Date(Date.now() - 31 * 86_400_000) },
      { anonId: "anon-banner-test-0004", event: "page_view", props: { banner: id } },
    ]);
    try {
      expect((await listBannersForAdmin(editor)).find((b) => b.id === id)!.clicks).toBe(2);
    } finally {
      await db.delete(analyticsEvents).where(like(analyticsEvents.anonId, "anon-banner-test-%"));
    }
  });

  it("whose city: a customer's default address, a partner's base city", async () => {
    const customer = await createTestUser("customer");
    users.push(customer.userId);
    expect(await bannerCityFor(customer)).toBeNull();
    await createAddress(customer, { label: "Home", line1: "Ward 9, Near Hanuman Mandir", area: "Bakhri", city: "Begusarai", pincode: "851111" });
    expect(await bannerCityFor(customer)).toBe("begusarai");

    const partner = await createTestMechanic("approved");
    users.push(partner.userId);
    await db.update(mechanics).set({ baseCity: "Patna" }).where(eq(mechanics.id, partner.userId));
    expect(await bannerCityFor(partner)).toBe("patna");
    await db.update(mechanics).set({ baseCity: "Ranchi" }).where(eq(mechanics.id, partner.userId));
    expect(await bannerCityFor(partner)).toBeNull();
  });
});
