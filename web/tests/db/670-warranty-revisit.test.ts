import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookingOffers, bookingOtps, bookings, estimates, mechanicLedger, mechanicLocations, mechanics, notifications } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { countWaitingRevisits, getRevisitInfo, listWarrantyRevisits } from "@/lib/data/warranty";
import { setSetting } from "@/lib/data/settings";
import { getDispatchQueue } from "@/lib/data/admin-dispatch";
import { alertUnassignedBookings } from "@/lib/services/alerts";
import { requestWarrantyRevisit, reviewWarrantyRevisit } from "@/lib/services/warranty";
import { cancelBooking, rescheduleBooking } from "@/lib/services/bookings";
import { adminAssign } from "@/lib/services/admin-bookings";
import { adminOffer, advanceDispatch, respondOffer } from "@/lib/services/dispatch";
import { completeJob, respondEstimate, submitEstimate } from "@/lib/services/jobs";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P8-T13 (FR-C-25 / FR-D-16, 06 §12): free warranty re-visits — who may ask (a repair, inside the
// warranty days, once), the held booking, staff approve / reject, the original technician first,
// free labour, no commission, and the staff queue.

const db = requireDb();
const users: string[] = [];
const fileMechanics: string[] = [];
const DAY = 24 * 60 * 60_000;
const KM = 1 / 111.045;
// A spot of its own (north-west of Begusarai), so other files' online mechanics are out of range.
const SPOT = { lat: 25.62, lng: 85.92 };
const tomorrow = () => addDays(todayIST(), 1);
const NOTE = "AC stopped cooling again after two days";

let acId: string;
let staff: Actor;
let otherCityStaff: Actor;
let owner: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function customer() {
  const c = await createTestUser("customer");
  users.push(c.userId);
  return c;
}

/** An approved partner `km` north of SPOT, online with a fresh location. */
async function tech(km: number) {
  const m = await createTestMechanic("approved", [acId]);
  users.push(m.userId);
  fileMechanics.push(m.userId);
  await db.update(mechanics).set({ isOnline: true, onlineSince: new Date(), employmentType: "partner", serviceRadiusKm: 10 }).where(eq(mechanics.id, m.userId));
  await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: SPOT.lat + km * KM, lng: SPOT.lng, updatedAt: new Date() });
  return m;
}

/** A finished job of `c` (by `mechanicId`), completed `daysAgo` days ago; a repair unless `repaired: false`. */
async function finishedJob(c: Actor, { mechanicId = null as string | null, daysAgo = 2, repaired = true, revisitOf = null as string | null } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `W${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status: "completed",
    addressSnapshot: { label: "Home", line1: "Ward 2", area: "Teghra", landmark: null, city: "Begusarai", pincode: "851133" },
    lat: SPOT.lat,
    lng: SPOT.lng,
    scheduledDate: addDays(todayIST(), -daysAgo),
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    approvedEstimatePaise: repaired ? 150000 : null,
    totalDuePaise: repaired ? 169900 : 19900,
    paymentStatus: "paid",
    completedAt: new Date(Date.now() - daysAgo * DAY),
    createdBy: c.userId,
    parentBookingId: revisitOf,
    isWarrantyRevisit: revisitOf !== null,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

const ask = (c: Actor, parentId: string, over: Partial<{ issueNote: string; scheduledDate: string; timeSlot: "09_12" | "12_15" }> = {}) =>
  requestWarrantyRevisit(c, parentId, { issueNote: NOTE, scheduledDate: tomorrow(), timeSlot: "12_15", ...over });
const row = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const eventsOf = async (id: string) => (await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(asc(bookingEvents.id))).map((e) => e.event);
const openOffer = async (id: string) => (await db.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, id)))[0];
const noticesTo = async (userId: string, bookingId: string) =>
  (await db.select({ type: notifications.type }).from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.bookingId, bookingId)))).map((n) => n.type);

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  const s = await createTestStaff("ops_agent", ["Begusarai"]);
  const o = await createTestStaff("ops_agent", ["Patna"]);
  const a = await createTestUser("admin");
  users.push(s.userId, o.userId, a.userId);
  owner = a;
  staff = s;
  otherCityStaff = o;
});

// This file's mechanics go offline after each test, so a later test's dispatch only sees its own.
afterEach(async () => {
  if (fileMechanics.length) {
    await db.update(mechanics).set({ isOnline: false, onlineSince: null }).where(inArray(mechanics.id, fileMechanics));
    await db.delete(mechanicLocations).where(inArray(mechanicLocations.mechanicId, fileMechanics));
  }
  await db.update(bookingOffers).set({ status: "withdrawn" }).where(and(inArray(bookingOffers.mechanicId, fileMechanics.length ? fileMechanics : ["-"]), eq(bookingOffers.status, "offered")));
});

afterAll(async () => {
  await setSetting(owner, "warranty_days", 30);
  await deleteTestUsers(users);
  await closeDb();
});

describe("requestWarrantyRevisit — eligibility", () => {
  it("a repair inside the warranty: a held, free booking on the original's address", async () => {
    const c = await customer();
    const parentId = await finishedJob(c);
    const { id, code, duplicate } = await ask(c, parentId);
    expect(duplicate).toBe(false);
    const r = await row(id);
    expect(r).toMatchObject({
      code,
      status: "pending",
      parentBookingId: parentId,
      isWarrantyRevisit: true,
      categoryId: acId,
      inspectionFeePaise: 0,
      totalDuePaise: 0,
      issueNote: NOTE,
      issueTags: [],
      scheduledDate: tomorrow(),
      timeSlot: "12_15",
      dispatchRetryAt: null,
      flags: ["warranty_review"],
      lat: SPOT.lat,
      lng: SPOT.lng,
    });
    expect(r.addressSnapshot.area).toBe("Teghra");
    expect((await db.select().from(bookingOtps).where(eq(bookingOtps.bookingId, id))).length).toBe(1);
    expect(await eventsOf(id)).toEqual(["revisit_requested"]);
    expect(await eventsOf(parentId)).toEqual(["revisit_requested"]);
    // The customer is told it arrived; staff in the city get it to review.
    expect(await noticesTo(c.userId, id)).toEqual(["revisit_requested"]);
    expect(await noticesTo(staff.userId, id)).toEqual(["revisit_waiting"]);
    expect(await noticesTo(otherCityStaff.userId, id)).toEqual([]);
  });

  it("once per repair; a re-visit the customer withdrew before assignment doesn't count, a rejected one does", async () => {
    const c = await customer();
    const parentId = await finishedJob(c);
    const first = await ask(c, parentId);
    await rejects(ask(c, parentId), "REVISIT_EXISTS");
    await cancelBooking(c, first.id, null);
    const second = await ask(c, parentId);
    await reviewWarrantyRevisit(staff, second.id, false, "Different fault, please book");
    await rejects(ask(c, parentId), "REVISIT_EXISTS");
  });

  it("only repairs, only the owner, not a re-visit of a re-visit, only inside the window", async () => {
    const c = await customer();
    const other = await customer();
    await rejects(ask(c, await finishedJob(c, { repaired: false })), "REVISIT_NOT_ALLOWED");
    const parentId = await finishedJob(c);
    await rejects(ask(other, parentId), "NOT_FOUND");
    await rejects(ask(c, await finishedJob(c, { revisitOf: parentId })), "REVISIT_NOT_ALLOWED");
    await rejects(ask(c, await finishedJob(c, { daysAgo: 31 })), "REVISIT_WINDOW_CLOSED");
    // The window follows Settings → warranty days; 0 switches re-visits off.
    await setSetting(owner, "warranty_days", 40);
    const late = await finishedJob(c, { daysAgo: 35 });
    expect((await ask(c, late)).id).toBeTruthy();
    await setSetting(owner, "warranty_days", 0);
    await rejects(ask(c, await finishedJob(c)), "REVISIT_NOT_ALLOWED");
    await setSetting(owner, "warranty_days", 30);
  });

  it("checks the note, the slot and the caller", async () => {
    const c = await customer();
    const parentId = await finishedJob(c);
    await rejects(ask(c, parentId, { issueNote: "short" }), "VALIDATION");
    await rejects(ask(c, parentId, { scheduledDate: addDays(todayIST(), -1) }), "SLOT_UNAVAILABLE");
    await rejects(requestWarrantyRevisit(staff, parentId, { issueNote: NOTE, scheduledDate: tomorrow(), timeSlot: "12_15" }), "FORBIDDEN");
  });

  it("the customer's view: the card while eligible, then the link both ways", async () => {
    const c = await customer();
    const parentId = await finishedJob(c, { daysAgo: 3 });
    const before = await getRevisitInfo(c, parentId);
    expect(before).toMatchObject({ parent: null, revisit: null, waiting: false, block: null });
    expect(before.endsAt!.getTime()).toBeGreaterThan(Date.now() + 26 * DAY);
    const { id, code } = await ask(c, parentId);
    expect(await getRevisitInfo(c, parentId)).toMatchObject({ revisit: { id, code, status: "pending", waiting: true }, block: "exists" });
    expect(await getRevisitInfo(c, id)).toMatchObject({ parent: { id: parentId }, waiting: true, block: "not_repaired", endsAt: null });
    await rejects(getRevisitInfo(await customer(), parentId), "NOT_FOUND");
  });
});

describe("held until staff decide", () => {
  it("no dispatch, no staff assign or offer, a reschedule doesn't start it", async () => {
    const c = await customer();
    const original = await tech(2);
    const { id } = await ask(c, await finishedJob(c, { mechanicId: original.userId }));
    expect((await advanceDispatch(id)).outcome).toBe("waiting");
    await db.update(bookings).set({ dispatchRetryAt: new Date() }).where(eq(bookings.id, id)); // even if a retry were due
    expect((await advanceDispatch(id)).outcome).toBe("skipped");
    await db.update(bookings).set({ dispatchRetryAt: null }).where(eq(bookings.id, id));
    await rejects(adminAssign(staff, id, { mechanicId: original.userId }), "REVISIT_NOT_APPROVED");
    await rejects(adminOffer(staff, id, original.userId), "REVISIT_NOT_APPROVED");
    await rescheduleBooking(c, id, { scheduledDate: addDays(todayIST(), 2), timeSlot: "09_12" });
    expect((await row(id)).dispatchRetryAt).toBeNull();
    expect(await openOffer(id)).toBeUndefined();
    // Not in the dispatch queue and no "needs staff" alert, even after 20 minutes: it has its own queue.
    await db.update(bookings).set({ createdAt: new Date(Date.now() - 20 * 60_000) }).where(eq(bookings.id, id));
    expect((await getDispatchQueue(staff)).unassigned.map((b) => b.id)).not.toContain(id);
    await alertUnassignedBookings();
    expect(await eventsOf(id)).not.toContain("unassigned_alert");
  });

  it("approve: the original technician is offered first even with someone nearer; then normal dispatch", async () => {
    const c = await customer();
    const original = await tech(3);
    const nearer = await tech(1);
    const parentId = await finishedJob(c, { mechanicId: original.userId });
    const { id } = await ask(c, parentId);
    await rejects(reviewWarrantyRevisit(otherCityStaff, id, true), "NOT_FOUND");
    expect(await reviewWarrantyRevisit(staff, id, true)).toEqual({ id, status: "pending" });
    const r = await row(id);
    expect(r.flags).toEqual([]);
    const first = await openOffer(id);
    expect(first?.mechanicId).toBe(original.userId);
    expect(await eventsOf(id)).toEqual(expect.arrayContaining(["revisit_approved", "offer_sent"]));
    expect(await noticesTo(c.userId, id)).toEqual(expect.arrayContaining(["revisit_requested", "revisit_approved"]));
    // They pass: the next round goes to the best other candidate.
    await respondOffer(original, first!.id, false);
    expect((await openOffer(id))?.mechanicId).toBe(nearer.userId);
    // Decided already.
    await rejects(reviewWarrantyRevisit(staff, id, false, "Too late now"), "INVALID_TRANSITION");
  });

  it("reject: cancelled by staff with the reason, no fee, the customer told", async () => {
    const c = await customer();
    const { id } = await ask(c, await finishedJob(c));
    await rejects(reviewWarrantyRevisit(staff, id, false, "no"), "VALIDATION");
    await rejects(reviewWarrantyRevisit(c, id, true), "FORBIDDEN");
    expect(await reviewWarrantyRevisit(staff, id, false, "Different fault — please book a visit")).toEqual({ id, status: "cancelled" });
    expect(await row(id)).toMatchObject({
      status: "cancelled",
      cancelledBy: "admin",
      cancelReason: "Different fault — please book a visit",
      cancellationFeePaise: 0,
      totalDuePaise: 0,
      flags: [],
    });
    expect(await eventsOf(id)).toEqual(["revisit_requested", "revisit_rejected"]);
    expect(await noticesTo(c.userId, id)).toEqual(expect.arrayContaining(["revisit_rejected"]));
    const [n] = await db.select({ params: notifications.params }).from(notifications).where(and(eq(notifications.bookingId, id), eq(notifications.type, "revisit_rejected")));
    expect(n?.params.reason).toBe("Different fault — please book a visit");
  });
});

describe("the visit: free labour, no commission", () => {
  it("labour above ₹0 is refused; parts the customer approves are paid without commission", async () => {
    const c = await customer();
    const m = await tech(2);
    const { id } = await ask(c, await finishedJob(c, { mechanicId: m.userId }));
    await reviewWarrantyRevisit(staff, id, true);
    await db.update(bookings).set({ status: "inspecting", mechanicId: m.userId, assignedAt: new Date(), startedAt: new Date() }).where(eq(bookings.id, id));
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(eq(bookingOffers.bookingId, id));

    await rejects(submitEstimate(m, id, { items: [{ kind: "labour", name: "Labour", amountPaise: 30000 }] }), "REVISIT_LABOUR_FREE");
    const sent = await submitEstimate(m, id, {
      items: [
        { kind: "part", name: "Capacitor", amountPaise: 45000 },
        { kind: "labour", name: "Labour", amountPaise: 0 },
      ],
    });
    expect(sent.totalPaise).toBe(45000);
    const [estimate] = await db.select({ id: estimates.id }).from(estimates).where(eq(estimates.bookingId, id));
    expect((await respondEstimate(c, estimate!.id, true)).totalDuePaise).toBe(45000);
    await completeJob(m, id, "cash", 45000);
    const entries = await db.select({ type: mechanicLedger.entryType, amount: mechanicLedger.amountPaise }).from(mechanicLedger).where(eq(mechanicLedger.bookingId, id));
    expect(entries.map((e) => e.type).sort()).toEqual(["collected", "job_earning"]);
  });

  it("a ₹0 visit completes with ₹0 collected", async () => {
    const c = await customer();
    const m = await tech(2);
    const { id } = await ask(c, await finishedJob(c, { mechanicId: m.userId }));
    await reviewWarrantyRevisit(staff, id, true);
    await db.update(bookings).set({ status: "in_repair", mechanicId: m.userId }).where(eq(bookings.id, id));
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(eq(bookingOffers.bookingId, id));
    expect((await completeJob(m, id, "cash", 0)).amountPaise).toBe(0);
    expect(await row(id)).toMatchObject({ status: "completed", paymentStatus: "paid" });
    expect(await db.select().from(mechanicLedger).where(eq(mechanicLedger.bookingId, id))).toEqual([]);
  });
});

describe("staff queue", () => {
  it("waiting / approved / rejected in the staff member's cities, and the badge count", async () => {
    const c = await customer();
    const waiting = await ask(c, await finishedJob(c));
    const approved = await ask(c, await finishedJob(c));
    const rejected = await ask(c, await finishedJob(c));
    await reviewWarrantyRevisit(staff, approved.id, true);
    await reviewWarrantyRevisit(staff, rejected.id, false, "Not a warranty fault");

    const ids = async (tab: "waiting" | "approved" | "rejected", who: Actor = staff) => (await listWarrantyRevisits(who, tab)).map((r) => r.id);
    expect(await ids("waiting")).toContain(waiting.id);
    expect(await ids("waiting")).not.toContain(approved.id);
    expect(await ids("approved")).toContain(approved.id);
    expect(await ids("approved")).not.toContain(rejected.id);
    expect(await ids("rejected")).toContain(rejected.id);
    expect(await ids("waiting", otherCityStaff)).not.toContain(waiting.id);
    const [first] = (await listWarrantyRevisits(staff, "waiting")).filter((r) => r.id === waiting.id);
    expect(first).toMatchObject({ code: waiting.code, issueNote: NOTE, city: "Begusarai", parent: { technician: null } });

    expect(await countWaitingRevisits(staff)).toBeGreaterThanOrEqual(1);
    expect(await countWaitingRevisits(c)).toBe(0);
    await rejects(listWarrantyRevisits(c, "waiting"), "FORBIDDEN");
  });
});
