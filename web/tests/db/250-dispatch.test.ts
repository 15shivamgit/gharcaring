import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookingOffers, bookings, chatBlocks, mechanicLocations, mechanics, profiles } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { setSetting } from "@/lib/data/settings";
import { cancelBooking, createBooking, rescheduleBooking } from "@/lib/services/bookings";
import { adminAssign, adminUnassign } from "@/lib/services/admin-bookings";
import { advanceDispatch, advanceDispatchIfDue, DISPATCH_RETRY_MS, respondOffer, runDispatchSweep } from "@/lib/services/dispatch";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P4-T07 (06-module-booking §4): auto-dispatch — the nearest suitable mechanic gets the offer;
// reject → the next one; accept → assigned; expiry, exclusions, the in-house bonus, retries and
// the limit, withdrawals by staff / cancel / reschedule, and races. P9-T14 (06 §19.6): a customer and
// a technician with a block in the chat between them aren't matched.

const db = requireDb();
const users: string[] = [];
const fileMechanics: string[] = [];
const fileBookings: string[] = [];
const KM = 1 / 111.045; // degrees of latitude per km
// ~13 km south of the usual Begusarai test pin, so mechanics other tests left online there are out of range.
const BASE = { lat: 25.3, lng: 86.13 };
const tomorrow = () => addDays(todayIST(), 1);
const MIN = 60_000;

let admin: Actor;
let acId: string;
let fridgeId: string;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** An approved mechanic `km` north of BASE, online with a fresh location unless told otherwise. */
async function tech({
  km,
  skills,
  inHouse = false,
  online = true,
  locationAgeMs = 0,
  serviceRadiusKm = 8,
}: { km: number; skills?: string[]; inHouse?: boolean; online?: boolean; locationAgeMs?: number; serviceRadiusKm?: number }) {
  const m = await createTestMechanic("approved", skills ?? [acId]);
  users.push(m.userId);
  fileMechanics.push(m.userId);
  await db
    .update(mechanics)
    .set({ isOnline: online, onlineSince: online ? new Date() : null, employmentType: inHouse ? "in_house" : "partner", serviceRadiusKm })
    .where(eq(mechanics.id, m.userId));
  await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: BASE.lat + km * KM, lng: BASE.lng, updatedAt: new Date(Date.now() - locationAgeMs) });
  return m;
}

async function customer(pin: { lat: number; lng: number } | null = BASE) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 4, Near Durga Mandir", area: "Barauni", city: "Begusarai", pincode: "851112", ...(pin ?? {}) });
  return { ...c, addressId: address.id };
}

async function book({ pin = BASE, date = tomorrow(), slot = "09_12" as const, now }: { pin?: { lat: number; lng: number } | null; date?: string; slot?: "09_12" | "12_15"; now?: Date } = {}) {
  const c = await customer(pin);
  const { id } = await createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: date, timeSlot: slot, issueTags: ["Not cooling"] }, now ? { now } : {});
  fileBookings.push(id);
  return { id, customer: c };
}

const offersOf = (bookingId: string) => db.select().from(bookingOffers).where(eq(bookingOffers.bookingId, bookingId)).orderBy(bookingOffers.offeredAt, bookingOffers.id);
const openOffer = async (bookingId: string) => (await db.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, bookingId)))[0];
const bookingRow = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const eventNames = async (id: string) => (await db.select({ e: bookingEvents.event }).from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(bookingEvents.id)).map((r) => r.e);

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  fridgeId = (await getActiveCategoryBySlug("fridge-repair"))!.id;
  const a = await createTestUser("admin");
  users.push(a.userId);
  admin = a;
});

// Each test starts clean: this file's mechanics offline, open offers withdrawn, bookings closed.
afterEach(async () => {
  if (fileMechanics.length) {
    await db.update(mechanics).set({ isOnline: false, onlineSince: null }).where(inArray(mechanics.id, fileMechanics));
    await db.delete(mechanicLocations).where(inArray(mechanicLocations.mechanicId, fileMechanics));
  }
  if (fileBookings.length) {
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(and(inArray(bookingOffers.bookingId, fileBookings), eq(bookingOffers.status, "offered")));
    await db.update(bookings).set({ status: "cancelled", dispatchRetryAt: null }).where(inArray(bookings.id, fileBookings));
  }
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("offer → reject → next → accept", () => {
  it("offers a new booking to the nearest of 3 online mechanics; rejecting moves it on; accepting assigns it", async () => {
    const near = await tech({ km: 1 });
    const middle = await tech({ km: 2 });
    await tech({ km: 3 });
    const before = Date.now();
    const { id, customer: c } = await book();

    const first = (await openOffer(id))!;
    expect(first).toMatchObject({ mechanicId: near.userId, status: "offered" });
    expect(first.distanceM).toBeGreaterThan(950);
    expect(first.distanceM).toBeLessThan(1050);
    expect(first.expiresAt.getTime() - first.offeredAt.getTime()).toBe(90_000); // offer_timeout_seconds
    expect(first.offeredAt.getTime()).toBeGreaterThanOrEqual(before - 1_000);
    expect(await bookingRow(id)).toMatchObject({ status: "pending", dispatchAttempts: 1, dispatchRetryAt: null });

    expect(await respondOffer(near, first.id, false)).toEqual({ bookingId: id, status: "rejected" });
    const second = (await openOffer(id))!;
    expect(second.mechanicId).toBe(middle.userId);

    expect(await respondOffer(middle, second.id, true)).toEqual({ bookingId: id, status: "assigned" });
    expect(await bookingRow(id)).toMatchObject({ status: "assigned", mechanicId: middle.userId, dispatchAttempts: 2, dispatchRetryAt: null });
    expect((await offersOf(id)).map((o) => [o.mechanicId, o.status])).toEqual([
      [near.userId, "rejected"],
      [middle.userId, "accepted"],
    ]);
    expect(await eventNames(id)).toEqual(["created", "offer_sent", "offer_rejected", "offer_sent", "assigned"]);

    // The offer_sent payload explains the choice; the customer sees only "assigned".
    const [sent] = await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.event, "offer_sent"))).limit(1);
    expect(sent!.payload).toMatchObject({ mechanicId: near.userId, attempt: 1, score: expect.any(Number), distanceM: first.distanceM });
    const detail = await getBookingForCustomer(c, id);
    expect(detail.events.map((e) => e.event)).toEqual(["created", "assigned"]);
  });
});

describe("who gets the offer", () => {
  it("an in-house technician beats an equal partner while dispatch_prefer_in_house is on, not when it's off", async () => {
    const partner = await tech({ km: 1 });
    const inHouse = await tech({ km: 2, inHouse: true });
    const on = await book();
    expect((await openOffer(on.id))!.mechanicId).toBe(inHouse.userId);
    await cancelBooking(on.customer, on.id); // frees the in-house technician's screen

    await setSetting(admin, "dispatch_prefer_in_house", false);
    try {
      const off = await book();
      expect((await openOffer(off.id))!.mechanicId).toBe(partner.userId);
    } finally {
      await setSetting(admin, "dispatch_prefer_in_house", true);
    }
  });

  it("skips offline, unskilled, stale, out-of-range, busy and already-busy-with-an-offer mechanics", async () => {
    await tech({ km: 0.5, online: false });
    await tech({ km: 0.6, skills: [fridgeId] });
    await tech({ km: 0.7, locationAgeMs: 25 * MIN }); // the app went quiet
    await tech({ km: 3, serviceRadiusKm: 2 }); // outside their own radius
    await tech({ km: 12 }); // outside the dispatch radius (10 km)
    const offered = await tech({ km: 0.8 });
    const busy = await tech({ km: 0.9 });
    const valid = await tech({ km: 5 });

    // Busy: already assigned a job in the same date + slot. Another slot doesn't matter.
    const job = await book();
    await adminAssign(admin, job.id, { mechanicId: busy.userId });
    // An open offer for another booking is on their screen (another slot, so only the offer excludes them).
    const other = await book({ slot: "12_15" });
    expect((await openOffer(other.id))!.mechanicId).toBe(offered.userId);

    const { id } = await book();
    expect((await openOffer(id))!.mechanicId).toBe(valid.userId);

    // Rejected → nobody else qualifies: counted as a round, retried in 2 min.
    const t0 = new Date();
    await respondOffer(valid, (await openOffer(id))!.id, false, { now: t0 });
    const row = await bookingRow(id);
    expect(row.dispatchAttempts).toBe(2);
    expect(row.dispatchRetryAt!.getTime()).toBe(t0.getTime() + DISPATCH_RETRY_MS);
    expect((await eventNames(id)).at(-1)).toBe("dispatch_no_candidates");
    // 2 min later the offer on `offered`'s screen (other booking) has run out, so they are free;
    // `valid` is never offered the same booking twice.
    expect(await advanceDispatch(id, { now: new Date(t0.getTime() + DISPATCH_RETRY_MS) })).toMatchObject({ outcome: "offered", mechanicId: offered.userId });
  });

  it("a deleted account left online is never offered a job (P8-T02, P8-T05)", async () => {
    const gone = await tech({ km: 0.3 });
    await db.update(profiles).set({ deletedAt: new Date() }).where(eq(profiles.id, gone.userId));
    const next = await tech({ km: 4 });
    const { id } = await book();
    expect((await openOffer(id))!.mechanicId).toBe(next.userId);
    expect((await offersOf(id)).map((o) => o.mechanicId)).not.toContain(gone.userId);
  });

  it("a customer and a technician aren't matched while one blocks the other in the chat, whoever did (P9-T14)", async () => {
    const byCustomer = await tech({ km: 0.5 });
    const byTechnician = await tech({ km: 0.6 });
    const next = await tech({ km: 4 });
    const c = await customer();
    await db.insert(chatBlocks).values([
      { id: uuidv7(), customerId: c.userId, mechanicId: byCustomer.userId, blockedBy: "customer" },
      { id: uuidv7(), customerId: c.userId, mechanicId: byTechnician.userId, blockedBy: "technician" },
    ]);
    const { id } = await createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: tomorrow(), timeSlot: "09_12", issueTags: ["Not cooling"] });
    fileBookings.push(id);
    expect((await openOffer(id))!.mechanicId).toBe(next.userId);
    await respondOffer(next, (await openOffer(id))!.id, false);
    expect((await offersOf(id)).map((o) => o.mechanicId)).toEqual([next.userId]);
    expect((await eventNames(id)).at(-1)).toBe("dispatch_no_candidates");
    // Anyone else's booking still goes to the nearest.
    expect((await openOffer((await book()).id))!.mechanicId).toBe(byCustomer.userId);
  });

  it("never auto-dispatches a booking without a map pin", async () => {
    await tech({ km: 1 });
    const { id } = await book({ pin: null });
    expect(await offersOf(id)).toEqual([]);
    expect(await bookingRow(id)).toMatchObject({ dispatchAttempts: 0, dispatchRetryAt: null });
    expect(await runDispatchSweep()).toMatchObject({ advanced: expect.any(Number) });
    expect(await offersOf(id)).toEqual([]);
  });
});

describe("expiry", () => {
  it("an answer after the timeout is too late; the status poll and the sweep move on", async () => {
    const a = await tech({ km: 1 });
    const b = await tech({ km: 2 });
    const c = await tech({ km: 3 });
    const t0 = new Date();
    const { id } = await book({ now: t0 });
    const first = (await openOffer(id))!;
    expect(first.mechanicId).toBe(a.userId);

    // 91 s later the accept fails, the offer is marked expired and the next one goes out (and commits).
    const late = new Date(t0.getTime() + 91_000);
    await rejects(respondOffer(a, first.id, true, { now: late }), "OFFER_NO_LONGER_AVAILABLE");
    expect((await offersOf(id)).map((o) => o.status)).toEqual(["expired", "offered"]);
    const second = (await openOffer(id))!;
    expect(second.mechanicId).toBe(b.userId);

    // The poll does nothing while the offer is live, and advances once it is overdue.
    expect(await advanceDispatchIfDue(id, { now: new Date(late.getTime() + 60_000) })).toBeNull();
    expect(await advanceDispatchIfDue(id, { now: new Date(late.getTime() + 91_000) })).toMatchObject({ outcome: "offered", mechanicId: c.userId });

    // The cron sweep does the same for the third.
    const third = (await openOffer(id))!;
    const result = await runDispatchSweep({ now: new Date(third.expiresAt.getTime() + 1) });
    expect(result.advanced).toBeGreaterThanOrEqual(1);
    expect((await offersOf(id)).map((o) => o.status)).toEqual(["expired", "expired", "expired"]);
    expect((await eventNames(id)).filter((e) => e === "offer_expired")).toHaveLength(3);
    expect((await eventNames(id)).at(-1)).toBe("dispatch_no_candidates");
  });

  it("gives up after max_dispatch_attempts rounds and tells staff once", async () => {
    await setSetting(admin, "max_dispatch_attempts", 2);
    try {
      const t0 = new Date();
      const { id } = await book({ now: t0 }); // nobody online near BASE
      expect(await bookingRow(id)).toMatchObject({ dispatchAttempts: 1 });

      // Before the retry time: nothing. After: the second (last) round → dispatch_exhausted.
      await runDispatchSweep({ now: new Date(t0.getTime() + 60_000) });
      expect(await bookingRow(id)).toMatchObject({ dispatchAttempts: 1 });
      await runDispatchSweep({ now: new Date(t0.getTime() + DISPATCH_RETRY_MS) });
      expect(await bookingRow(id)).toMatchObject({ dispatchAttempts: 2, dispatchRetryAt: null, status: "pending" });
      expect(await eventNames(id)).toEqual(["created", "dispatch_no_candidates", "dispatch_no_candidates", "dispatch_exhausted"]);

      // Later sweeps leave it to staff.
      await tech({ km: 1 });
      await runDispatchSweep({ now: new Date(t0.getTime() + 10 * MIN) });
      expect(await offersOf(id)).toEqual([]);
      expect((await eventNames(id)).filter((e) => e === "dispatch_exhausted")).toHaveLength(1);
    } finally {
      await setSetting(admin, "max_dispatch_attempts", 5);
    }
  });
});

describe("races and checks", () => {
  it("two accepts at once: exactly one wins", async () => {
    const a = await tech({ km: 1 });
    const { id } = await book();
    const offer = (await openOffer(id))!;
    const results = await Promise.allSettled([respondOffer(a, offer.id, true), respondOffer(a, offer.id, true)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toBeInstanceOf(AppError);
    expect((failed.reason as AppError).code).toBe("OFFER_NO_LONGER_AVAILABLE");
    expect(await bookingRow(id)).toMatchObject({ status: "assigned", mechanicId: a.userId });
    expect((await eventNames(id)).filter((e) => e === "assigned")).toHaveLength(1);
  });

  it("only the offered mechanic can answer", async () => {
    const a = await tech({ km: 1 });
    const stranger = await tech({ km: 9, online: false });
    const { id, customer: c } = await book();
    const offer = (await openOffer(id))!;
    await rejects(respondOffer(stranger, offer.id, true), "NOT_FOUND");
    await rejects(respondOffer(c, offer.id, true), "FORBIDDEN");
    await rejects(respondOffer(a, "not-a-uuid", true), "NOT_FOUND");
    await rejects(respondOffer(a, offer.id, "yes"), "VALIDATION");
    expect((await openOffer(id))!.id).toBe(offer.id);
  });

  it("accepting when staff have meanwhile given them a job in that slot: withdrawn, next one offered", async () => {
    const a = await tech({ km: 1 });
    const b = await tech({ km: 2 });
    const { id } = await book();
    const offer = (await openOffer(id))!;
    expect(offer.mechanicId).toBe(a.userId);

    // Staff assign A to another job in the same slot (that booking was pinless, so no offers there).
    const manual = await book({ pin: null });
    await adminAssign(admin, manual.id, { mechanicId: a.userId });

    await rejects(respondOffer(a, offer.id, true), "OFFER_NO_LONGER_AVAILABLE");
    expect((await offersOf(id)).map((o) => [o.mechanicId, o.status])).toEqual([
      [a.userId, "withdrawn"],
      [b.userId, "offered"],
    ]);
  });
});

describe("a block made while the offer is open (P9-T14)", () => {
  it("accepting it is refused and the next one is asked; the reason is in the log", async () => {
    const a = await tech({ km: 1 });
    const b = await tech({ km: 2 });
    const { id, customer: c } = await book();
    const offer = (await openOffer(id))!;
    expect(offer.mechanicId).toBe(a.userId);
    await db.insert(chatBlocks).values({ id: uuidv7(), customerId: c.userId, mechanicId: a.userId, blockedBy: "customer" });

    await rejects(respondOffer(a, offer.id, true), "OFFER_NO_LONGER_AVAILABLE");
    expect(await bookingRow(id)).toMatchObject({ status: "pending", mechanicId: null });
    expect((await offersOf(id)).map((o) => [o.mechanicId, o.status])).toEqual([
      [a.userId, "withdrawn"],
      [b.userId, "offered"],
    ]);
    const [withdrawn] = await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.event, "offer_withdrawn")));
    expect(withdrawn!.payload).toMatchObject({ reason: "chat_blocked", mechanicId: a.userId });
  });
});

describe("withdrawals", () => {
  it("staff assignment and cancellation withdraw the open offer", async () => {
    const a = await tech({ km: 1 });
    const b = await tech({ km: 2, online: false });
    const first = await book();
    const offer = (await openOffer(first.id))!;
    await adminAssign(admin, first.id, { mechanicId: b.userId });
    expect((await offersOf(first.id)).map((o) => o.status)).toEqual(["withdrawn"]);
    expect(await eventNames(first.id)).toContain("offer_withdrawn");
    await rejects(respondOffer(a, offer.id, true), "OFFER_NO_LONGER_AVAILABLE");

    const second = await book();
    expect((await openOffer(second.id))!.mechanicId).toBe(a.userId);
    await cancelBooking(second.customer, second.id);
    expect((await offersOf(second.id)).map((o) => o.status)).toEqual(["withdrawn"]);
    expect(await bookingRow(second.id)).toMatchObject({ status: "cancelled" });
  });

  it("rescheduling a pending booking starts again; unassigning goes back to dispatch", async () => {
    const a = await tech({ km: 1 });
    const b = await tech({ km: 2 });
    const { id, customer: c } = await book();
    expect((await openOffer(id))!.mechanicId).toBe(a.userId);

    // A new slot: A's offer for the old one is withdrawn, and A is not offered again — B is.
    await rescheduleBooking(c, id, { scheduledDate: tomorrow(), timeSlot: "12_15" });
    expect((await offersOf(id)).map((o) => [o.mechanicId, o.status])).toEqual([
      [a.userId, "withdrawn"],
      [b.userId, "offered"],
    ]);

    // B accepts; staff unassign → dispatch runs again, but A and B were both offered already.
    await respondOffer(b, (await openOffer(id))!.id, true);
    const c3 = await tech({ km: 3 });
    await adminUnassign(admin, id, "Technician's bike broke down");
    expect(await bookingRow(id)).toMatchObject({ status: "pending", mechanicId: null });
    expect((await openOffer(id))!.mechanicId).toBe(c3.userId);
  });
});
