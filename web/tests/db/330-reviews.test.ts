import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookingEvents, bookings, mechanics, reviews } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { setReviewHidden, submitReview } from "@/lib/services/reviews";
import { REVIEW_WINDOW_MS } from "@/lib/reviews/rules";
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
