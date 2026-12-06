import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookingEvents, bookings, mechanics, profiles, reviews } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { setReviewHidden, submitReview } from "@/lib/services/reviews";
import { getOwnRating, getOwnReview, getOwnReviews, getRatePrompt, listReviewsForAdmin } from "@/lib/data/reviews";
import { RATE_PROMPT_DAYS, REVIEW_WINDOW_MS } from "@/lib/reviews/rules";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P6-T06: submitReview (the booking's customer, once, within 30 days) keeps the technician's
// rating_avg / rating_count right; staff hiding a review takes it out of both (06 §14).

const db = requireDb();
const users: string[] = [];
const DAY = addDays(todayIST(), -2);
const NOW = new Date();

let acId: string;
let c: Actor;
let other: Actor;
let admin: Actor;

async function refused(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function technician(): Promise<Actor> {
  const m = await createTestMechanic("approved", [acId]);
  users.push(m.userId);
  return m;
}

async function booking(mechanicId: string | null, { status = "completed" as BookingStatus, completedAt = new Date(NOW.getTime() - 60 * 60_000), customer = c } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `V${id.replace(/-/g, "").slice(-12)}`,
    customerId: customer.userId,
    mechanicId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Ward 3", landmark: null, city: "Begusarai", pincode: "851101" },
    lat: 25.4,
    lng: 86.1,
    scheduledDate: DAY,
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: customer.userId,
    flags: [],
    assignedAt: mechanicId ? new Date(NOW.getTime() - 5 * 60 * 60_000) : null,
    completedAt: status === "completed" ? completedAt : null,
  });
  return id;
}

const ratingOf = async (mechanicId: string) => (await db.select({ avg: mechanics.ratingAvg, count: mechanics.ratingCount }).from(mechanics).where(eq(mechanics.id, mechanicId)))[0]!;
const reviewCount = async (bookingId: string) => (await db.select().from(reviews).where(eq(reviews.bookingId, bookingId))).length;

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  c = await createTestUser("customer");
  other = await createTestUser("customer");
  admin = await createTestUser("admin");
  users.push(c.userId, other.userId, admin.userId);
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("submitReview", () => {
  it("each review updates the technician's average and count; the review, its tags and a staff-only event are stored", async () => {
    const m = await technician();
    expect(await ratingOf(m.userId)).toEqual({ avg: 0, count: 0 });

    const first = await booking(m.userId);
    const r1 = await submitReview(c, first, { rating: 4, tags: ["punctual", "polite"], comment: "  Fixed the AC quickly  " }, { now: NOW });
    expect(r1).toMatchObject({ bookingId: first, mechanicId: m.userId, rating: 4, tags: ["punctual", "polite"], comment: "Fixed the AC quickly", ratingAvg: 4, ratingCount: 1 });
    expect(await ratingOf(m.userId)).toEqual({ avg: 4, count: 1 });

    await submitReview(c, await booking(m.userId), { rating: 5 }, { now: NOW });
    expect(await ratingOf(m.userId)).toEqual({ avg: 4.5, count: 2 });
    await submitReview(c, await booking(m.userId), { rating: 4 }, { now: NOW });
    expect(await ratingOf(m.userId)).toEqual({ avg: 4.3, count: 3 }); // 13 / 3
    await submitReview(other, await booking(m.userId, { customer: other }), { rating: 2, tags: ["late"] }, { now: NOW });
    expect(await ratingOf(m.userId)).toEqual({ avg: 3.8, count: 4 }); // 15 / 4 = 3.75, half up

    const [row] = await db.select().from(reviews).where(eq(reviews.bookingId, first));
    expect(row).toMatchObject({ customerId: c.userId, mechanicId: m.userId, rating: 4, tags: ["punctual", "polite"], comment: "Fixed the AC quickly", isHidden: false });
    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, first));
    expect(events.map((e) => ({ event: e.event, actor: e.actorType, payload: e.payload }))).toEqual([{ event: "reviewed", actor: "customer", payload: { rating: 4 } }]);
    // Staff only: not in the customer's timeline.
    expect((await getBookingForCustomer(c, first)).events.map((e) => e.event)).not.toContain("reviewed");
  });

  it("duplicates are refused — one after another and two at once — and the count stays", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    await submitReview(c, id, { rating: 5 }, { now: NOW });
    await refused(submitReview(c, id, { rating: 1 }, { now: NOW }), "ALREADY_REVIEWED");
    expect(await ratingOf(m.userId)).toEqual({ avg: 5, count: 1 });

    const twice = await booking(m.userId);
    const results = await Promise.allSettled([submitReview(c, twice, { rating: 3 }, { now: NOW }), submitReview(c, twice, { rating: 1 }, { now: NOW })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(AppError);
    expect((rejected.reason as AppError).code).toBe("ALREADY_REVIEWED");
    expect(await reviewCount(twice)).toBe(1);
    expect((await ratingOf(m.userId)).count).toBe(2);
  });

  it("only the booking's customer, only completed, only within 30 days; bad input writes nothing", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    await refused(submitReview(other, id, { rating: 5 }, { now: NOW }), "NOT_FOUND");
    await refused(submitReview(c, uuidv7(), { rating: 5 }, { now: NOW }), "NOT_FOUND");
    await refused(submitReview(m, id, { rating: 5 }, { now: NOW }), "FORBIDDEN");
    await refused(submitReview(admin, id, { rating: 5 }, { now: NOW }), "FORBIDDEN");
    await refused(submitReview(c, await booking(m.userId, { status: "in_repair" }), { rating: 5 }, { now: NOW }), "NOT_ALLOWED");
    await refused(submitReview(c, await booking(null, { status: "cancelled" }), { rating: 5 }, { now: NOW }), "NOT_ALLOWED");

    const old = await booking(m.userId, { completedAt: new Date(NOW.getTime() - REVIEW_WINDOW_MS - 60_000) });
    await refused(submitReview(c, old, { rating: 5 }, { now: NOW }), "REVIEW_WINDOW_CLOSED");
    const lastDay = await booking(m.userId, { completedAt: new Date(NOW.getTime() - REVIEW_WINDOW_MS + 60_000) });
    await submitReview(c, lastDay, { rating: 3 }, { now: NOW });

    for (const input of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: 5, tags: ["late"] }, { rating: 5, tags: ["polite", "polite"] }, { rating: 5, comment: "x".repeat(501) }]) {
      await refused(submitReview(c, id, input as never, { now: NOW }), "VALIDATION");
    }
    expect(await reviewCount(id)).toBe(0);
    expect(await ratingOf(m.userId)).toEqual({ avg: 3, count: 1 });
  });

  it("the database refuses stars outside 1–5 even without the service", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    await expect(db.insert(reviews).values({ bookingId: id, customerId: c.userId, mechanicId: m.userId, rating: 6, tags: [] })).rejects.toThrow();
    expect(await reviewCount(id)).toBe(0);
  });
});

describe("setReviewHidden", () => {
  it("hiding takes a review out of the average and count, showing it puts it back; each change audited once", async () => {
    const m = await technician();
    const good = await booking(m.userId);
    const bad = await booking(m.userId);
    await submitReview(c, good, { rating: 5 }, { now: NOW });
    await submitReview(c, bad, { rating: 1, tags: ["rude"], comment: "abusive words" }, { now: NOW });
    expect(await ratingOf(m.userId)).toEqual({ avg: 3, count: 2 });

    expect(await setReviewHidden(admin, bad, true, "  Abusive language  ")).toEqual({ bookingId: bad, hidden: true, changed: true, ratingAvg: 5, ratingCount: 1 });
    expect(await ratingOf(m.userId)).toEqual({ avg: 5, count: 1 });
    expect((await db.select().from(reviews).where(eq(reviews.bookingId, bad)))[0]!.isHidden).toBe(true);

    // Hiding it again changes nothing and writes no second audit row.
    expect(await setReviewHidden(admin, bad, true)).toEqual({ bookingId: bad, hidden: true, changed: false, ratingAvg: 5, ratingCount: 1 });
    const audit = async () =>
      (await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.targetTable, "reviews"), eq(adminAuditLog.targetId, bad)))).map((a) => ({ action: a.action, by: a.adminId, payload: a.payload }));
    expect(await audit()).toEqual([{ action: "review.hide", by: admin.userId, payload: { reason: "Abusive language", rating: 1 } }]);

    expect(await setReviewHidden(admin, bad, false)).toMatchObject({ hidden: false, changed: true, ratingAvg: 3, ratingCount: 2 });
    expect((await audit()).map((a) => a.action)).toEqual(["review.hide", "review.unhide"]);

    // The only visible review hidden: back to no rating.
    await setReviewHidden(admin, good, true);
    await setReviewHidden(admin, bad, true);
    expect(await ratingOf(m.userId)).toEqual({ avg: 0, count: 0 });
  });

  it("staff only; a booking without a review is not found; bad input refused", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    await submitReview(c, id, { rating: 4 }, { now: NOW });
    await refused(setReviewHidden(c, id, true), "FORBIDDEN");
    await refused(setReviewHidden(m, id, true), "FORBIDDEN");
    await refused(setReviewHidden(admin, await booking(m.userId), true), "NOT_FOUND");
    await refused(setReviewHidden(admin, uuidv7(), true), "NOT_FOUND");
    await refused(setReviewHidden(admin, id, "yes"), "VALIDATION");
    await refused(setReviewHidden(admin, id, true, "x".repeat(201)), "VALIDATION");
    expect(await ratingOf(m.userId)).toEqual({ avg: 4, count: 1 });
  });
});

// P6-T07: the reads behind the rating screens (03 §3a `reviews`).
describe("review reads", () => {
  const DAY_MS = 24 * 60 * 60_000;

  it("the author reads their own review (hidden too); nobody else's", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    expect(await getOwnReview(c, id)).toBeNull();
    await submitReview(c, id, { rating: 2, tags: ["late"], comment: "Late" }, { now: NOW });
    await setReviewHidden(admin, id, true);
    expect(await getOwnReview(c, id)).toMatchObject({ rating: 2, tags: ["late"], comment: "Late", isHidden: true });
    expect(await getOwnReview(other, id)).toBeNull();
    await refused(getOwnReview(m, id), "FORBIDDEN");
  });

  it("the home prompt: the latest visit completed in the last 7 days without a review", async () => {
    const fresh = await createTestUser("customer");
    users.push(fresh.userId);
    const m = await technician();
    await db.update(profiles).set({ fullName: "Ravi Kumar" }).where(eq(profiles.id, m.userId));
    expect(await getRatePrompt(fresh, { now: NOW })).toBeNull();

    await booking(m.userId, { customer: fresh, completedAt: new Date(NOW.getTime() - (RATE_PROMPT_DAYS + 1) * DAY_MS) }); // too old for the card
    await booking(m.userId, { customer: fresh, status: "in_repair" });
    expect(await getRatePrompt(fresh, { now: NOW })).toBeNull();

    const older = await booking(m.userId, { customer: fresh, completedAt: new Date(NOW.getTime() - 3 * DAY_MS) });
    const newer = await booking(m.userId, { customer: fresh, completedAt: new Date(NOW.getTime() - 1 * DAY_MS) });
    expect(await getRatePrompt(fresh, { now: NOW })).toMatchObject({ bookingId: newer, mechanicName: "Ravi Kumar", category: { nameEn: "AC Repair" } });
    await submitReview(fresh, newer, { rating: 5 }, { now: NOW });
    expect((await getRatePrompt(fresh, { now: NOW }))!.bookingId).toBe(older);
    await submitReview(fresh, older, { rating: 4 }, { now: NOW });
    expect(await getRatePrompt(fresh, { now: NOW })).toBeNull();
    await refused(getRatePrompt(m), "FORBIDDEN");
  });

  it("the technician: own visible reviews with the star counts, never who wrote them; hidden ones left out", async () => {
    const m = await technician();
    const someoneElse = await technician();
    expect(await getOwnReviews(m)).toEqual({ ratingAvg: 0, ratingCount: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, reviews: [] });
    const a = await booking(m.userId);
    const b = await booking(m.userId);
    const hidden = await booking(m.userId);
    await submitReview(c, a, { rating: 5, tags: ["skilled"], comment: "Great" }, { now: new Date(NOW.getTime() - 2000) });
    await submitReview(c, b, { rating: 3 }, { now: new Date(NOW.getTime() - 1000) });
    await submitReview(c, hidden, { rating: 1, comment: "abuse" }, { now: NOW });
    await submitReview(c, await booking(someoneElse.userId), { rating: 1 }, { now: NOW });
    await setReviewHidden(admin, hidden, true);

    const mine = await getOwnReviews(m);
    expect(mine).toMatchObject({ ratingAvg: 4, ratingCount: 2, stars: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 } });
    expect(mine.reviews.map((r) => r.bookingId)).toEqual([b, a]); // newest first
    expect(mine.reviews[1]).toEqual({ bookingId: a, rating: 5, tags: ["skilled"], comment: "Great", createdAt: expect.any(Date), category: { nameEn: "AC Repair", nameHi: expect.any(String) } });
    expect(Object.keys(mine.reviews[0]!)).not.toContain("customerId");
    expect(await getOwnRating(m)).toEqual({ ratingAvg: 4, ratingCount: 2 });
    await refused(getOwnReviews(c), "FORBIDDEN");
    await refused(getOwnRating(admin), "FORBIDDEN");
  });

  it("staff: every review of a technician, hidden ones marked, the customer's number masked", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    await submitReview(c, id, { rating: 1, tags: ["rude"] }, { now: NOW });
    await setReviewHidden(admin, id, true);
    const list = await listReviewsForAdmin(admin, m.userId);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ bookingId: id, rating: 1, tags: ["rude"], isHidden: true, code: expect.stringMatching(/^V/) });
    expect(list[0]!.customerPhone).not.toBe((c as { phone?: string }).phone);
    expect(list[0]!.customerPhone).toMatch(/[x•*X]/);
    await refused(listReviewsForAdmin(c, m.userId), "FORBIDDEN");
    await refused(listReviewsForAdmin(m, m.userId), "FORBIDDEN");
  });
});
