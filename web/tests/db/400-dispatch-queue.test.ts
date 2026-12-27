import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookingEvents, bookingOffers, bookings, chatBlocks, mechanicLocations, mechanics, profiles } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getAdminDashboard } from "@/lib/data/admin-dashboard";
import { countDispatchQueue, getDispatchQueue } from "@/lib/data/admin-dispatch";
import { createBooking } from "@/lib/services/bookings";
import { adminOffer, respondOffer } from "@/lib/services/dispatch";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { closeServiceArea, createTestMechanic, createTestStaff, createTestUser, deleteTestUsers, openServiceArea } from "./helpers";

// AC-T04 (09 §6.1, 06 §4 "Staff offers"): the dispatch queue's three columns, its counts (the same
// as the dashboard's), the "Offer to…" picks, and adminOffer's rules.

const db = requireDb();
const users: string[] = [];
const KM = 1 / 111.045;
// Far from the other files' pins (~25 km west of Begusarai), so nobody else's technician is in range.
const BASE = { lat: 25.25, lng: 85.9 };
// Bookings and technicians are moved into this file's own city, so a staff member scoped to it sees only them.
const CITY = `DQ-${Math.random().toString(36).slice(2, 8)}`;
const tomorrow = () => addDays(todayIST(), 1);
const MIN = 60_000;

let acId: string;
let fridgeId: string;
let desk: Actor; // ops agent, scoped to CITY
let elsewhere: Actor; // ops agent for another city
let finance: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** An approved technician in CITY, `km` north of BASE; online with a fresh location unless told otherwise. */
async function tech(name: string, { km, skills, online = true, located = true, city = CITY }: { km: number; skills?: string[]; online?: boolean; located?: boolean; city?: string }) {
  const m = await createTestMechanic("approved", skills ?? [acId]);
  users.push(m.userId);
  await db.update(mechanics).set({ isOnline: online, onlineSince: online ? new Date() : null, baseCity: city }).where(eq(mechanics.id, m.userId));
  await db.update(profiles).set({ fullName: name }).where(eq(profiles.id, m.userId));
  if (located) await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: BASE.lat + km * KM, lng: BASE.lng, updatedAt: new Date() });
  return m;
}

/** A pending AC booking in CITY (pinned at BASE unless `pin: null`), made before any technician is online. */
async function book({ pin = BASE, slot = "09_12" as "09_12" | "12_15" }: { pin?: { lat: number; lng: number } | null; slot?: "09_12" | "12_15" } = {}) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 2, Near Shiv Mandir", area: "Teghra", city: "Begusarai", pincode: "851133", ...(pin ?? {}) });
  const { id } = await createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: tomorrow(), timeSlot: slot, issueTags: ["Not cooling"] });
  // `city` is generated from the address snapshot.
  await db.update(bookings).set({ addressSnapshot: sql`JSON_SET(${bookings.addressSnapshot}, '$.city', ${CITY})` }).where(eq(bookings.id, id));
  return id;
}

const ids = <T extends { id: string }>(rows: readonly T[]) => rows.map((r) => r.id);

let unpinned: string;
let fresh: string;
let stale: string;
let atRisk: string;
let notLate: string;
let near: Actor;
let far: Actor;
let offline: Actor;
let noSkill: Actor;
let busy: Actor;
let outside: Actor;

let area: string | undefined;

beforeAll(async () => {
  area = await openServiceArea(BASE); // P4-T05: booking at BASE needs an area there
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  fridgeId = (await getActiveCategoryBySlug("fridge-repair"))!.id;
  desk = await createTestStaff("ops_agent", [CITY]);
  elsewhere = await createTestStaff("ops_agent", ["Patna"]);
  finance = await createTestStaff("finance");
  users.push(desk.userId, elsewhere.userId, finance.userId);

  // Bookings first: no technician is online yet, so auto-dispatch finds nobody.
  fresh = await book();
  stale = await book();
  unpinned = await book({ pin: null });
  atRisk = await book();
  notLate = await book();
  // 15 minutes old → on the dashboard's Needs attention list.
  await db.update(bookings).set({ createdAt: new Date(Date.now() - 15 * MIN), dispatchRetryAt: null }).where(eq(bookings.id, stale));
  await db.update(bookings).set({ dispatchRetryAt: null }).where(inArray(bookings.id, [fresh, unpinned]));

  near = await tech("Near Kumar", { km: 1 });
  far = await tech("Far Kumar", { km: 3 });
  offline = await tech("Offline Kumar", { km: 0.5, online: false });
  noSkill = await tech("Fridge Kumar", { km: 0.2, skills: [fridgeId] });
  busy = await tech("Busy Kumar", { km: 0.3 });
  outside = await tech("Patna Kumar", { km: 0.1, city: "Patna" });

  // Busy has a job in the same date + slot; the at-risk booking was assigned for yesterday, the other for tomorrow.
  await db.update(bookings).set({ status: "assigned", mechanicId: busy.userId, assignedAt: new Date(), dispatchRetryAt: null }).where(eq(bookings.id, notLate));
  await db
    .update(bookings)
    .set({ status: "assigned", mechanicId: far.userId, assignedAt: new Date(), scheduledDate: addDays(todayIST(), -1), timeSlot: "12_15", dispatchRetryAt: null })
    .where(eq(bookings.id, atRisk));
});

afterAll(async () => {
  await closeServiceArea(area);
  await deleteTestUsers(users);
  await closeDb();
});

describe("the queue's columns and counts", () => {
  it("Unassigned / Offers in progress / At risk, in the staff member's cities, with the dashboard's numbers", async () => {
    const offer = await adminOffer(desk, fresh, near.userId);
    const now = new Date();
    const q = await getDispatchQueue(desk, { now });

    expect(ids(q.unassigned).sort()).toEqual([stale, unpinned].sort());
    expect(ids(q.offering)).toEqual([fresh]);
    expect(ids(q.atRisk)).toEqual([atRisk]);
    expect(q.counts).toEqual({ unassigned: 2, offering: 1, atRisk: 1, needsAttention: 1 });
    expect(await countDispatchQueue(desk, now)).toEqual(q.counts);
    // The dashboard's "needs staff" count is the same query.
    expect((await getAdminDashboard(desk, { now })).stalePendingCount).toBe(q.counts.needsAttention);

    const [offering] = q.offering;
    expect(offering).toMatchObject({ offerId: offer.offerId, mechanicName: "Near Kumar", byStaff: true, totalMs: 90_000 });
    expect(offering!.remainingMs).toBeGreaterThan(80_000);
    expect(q.atRisk[0]).toMatchObject({ mechanicName: "Far Kumar" });
    expect(q.atRisk[0]!.minutesLate).toBeGreaterThan(12 * 60);

    const staleCard = q.unassigned.find((b) => b.id === stale)!;
    expect(staleCard).toMatchObject({ needsAttention: true, hasPin: true, reason: "waiting" });
    expect(staleCard.waitedMs).toBeGreaterThanOrEqual(15 * MIN);
    expect(q.unassigned.find((b) => b.id === unpinned)).toMatchObject({ needsAttention: false, hasPin: false, reason: "no_pin" });

    // Another city's desk sees none of it; finance can't open the queue.
    const other = await getDispatchQueue(elsewhere, { now });
    expect([...ids(other.unassigned), ...ids(other.offering), ...ids(other.atRisk)]).not.toContain(fresh);
    await rejects(getDispatchQueue(finance), "FORBIDDEN");
    expect(await countDispatchQueue(finance)).toEqual({ unassigned: 0, offering: 0, atRisk: 0, needsAttention: 0 });

    await db.update(bookingOffers).set({ status: "withdrawn" }).where(eq(bookingOffers.id, offer.offerId));
  });

  it("an offer whose time is up puts the booking back in Unassigned", async () => {
    const offer = await adminOffer(desk, fresh, near.userId);
    const later = new Date(offer.expiresAt.getTime() + 1_000);
    const q = await getDispatchQueue(desk, { now: later });
    expect(ids(q.unassigned)).toContain(fresh);
    expect(ids(q.offering)).not.toContain(fresh);
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(eq(bookingOffers.id, offer.offerId));
  });
});

describe("Offer to… picks", () => {
  it("only skilled technicians free in the slot and in the staff member's cities; online nearest first", async () => {
    const q = await getDispatchQueue(desk);
    const picks = q.unassigned.find((b) => b.id === stale)!.picks;
    // Technicians with no city yet are in every scope, so others may follow ours.
    expect(picks.slice(0, 3).map((p) => p.name)).toEqual(["Near Kumar", "Far Kumar", "Offline Kumar"]);
    expect(picks.slice(0, 3).map((p) => p.canOffer)).toEqual([true, true, false]);
    expect(picks[0]!.distanceM).toBeGreaterThan(950);
    expect(picks[0]!.distanceM).toBeLessThan(1050);
    expect(picks.map((p) => p.id)).not.toContain(noSkill.userId);
    expect(picks.map((p) => p.id)).not.toContain(busy.userId);
    expect(picks.map((p) => p.id)).not.toContain(outside.userId);

    // No pin: no distances and no offers; Assign only.
    const pinless = q.unassigned.find((b) => b.id === unpinned)!.picks;
    expect(pinless.slice(0, 3).map((p) => p.name)).toEqual(["Far Kumar", "Near Kumar", "Offline Kumar"]); // same city, then by name
    expect(pinless.every((p) => p.distanceM === null && !p.canOffer)).toBe(true);
  });

  it("a technician who already has a live offer can be assigned but not offered another", async () => {
    const offer = await adminOffer(desk, fresh, near.userId);
    const picks = (await getDispatchQueue(desk)).unassigned.find((b) => b.id === stale)!.picks;
    expect(picks.find((p) => p.id === near.userId)).toMatchObject({ canOffer: false, online: true });
    await rejects(adminOffer(desk, stale, near.userId), "MECHANIC_UNAVAILABLE");
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(eq(bookingOffers.id, offer.offerId));
  });
});

describe("a block in the chat between the customer and a technician (P9-T14, 06 §19.6)", () => {
  it("leaves them out of that customer's picks, and staff can't offer; other customers' bookings aren't touched", async () => {
    const [{ customerId }] = (await db.select({ customerId: bookings.customerId }).from(bookings).where(eq(bookings.id, stale))) as [{ customerId: string }];
    const id = uuidv7();
    await db.insert(chatBlocks).values({ id, customerId, mechanicId: near.userId, blockedBy: "technician" });
    try {
      const { unassigned } = await getDispatchQueue(desk);
      const picksOf = (booking: string) => unassigned.find((b) => b.id === booking)!.picks.map((p) => p.name);
      expect(picksOf(stale).slice(0, 2)).toEqual(["Far Kumar", "Offline Kumar"]);
      expect(picksOf(stale)).not.toContain("Near Kumar");
      expect(picksOf(fresh)[0]).toBe("Near Kumar");
      // The page isn't told whose booking it is.
      expect(unassigned.find((b) => b.id === stale)).not.toHaveProperty("customerId");
      await rejects(adminOffer(desk, stale, near.userId), "PAIR_BLOCKED");
    } finally {
      await db.delete(chatBlocks).where(eq(chatBlocks.id, id));
    }
  });
});

describe("adminOffer", () => {
  it("sends a normal job offer: not a dispatch attempt; a second staff offer withdraws the first", async () => {
    const before = (await db.select().from(bookings).where(eq(bookings.id, stale)))[0]!;
    const first = await adminOffer(desk, stale, near.userId);
    expect(first.distanceM).toBeGreaterThan(950);
    const [row] = await db.select().from(bookingOffers).where(eq(bookingOffers.id, first.offerId));
    expect(row).toMatchObject({ bookingId: stale, mechanicId: near.userId, status: "offered" });
    expect(row!.expiresAt.getTime() - row!.offeredAt.getTime()).toBe(90_000);
    const after = (await db.select().from(bookings).where(eq(bookings.id, stale)))[0]!;
    expect(after.dispatchAttempts).toBe(before.dispatchAttempts);

    const [sent] = await db
      .select()
      .from(bookingEvents)
      .where(and(eq(bookingEvents.bookingId, stale), eq(bookingEvents.event, "offer_sent")))
      .orderBy(bookingEvents.id);
    expect(sent).toMatchObject({ actorType: "admin", actorId: desk.userId });
    expect(sent!.payload).toMatchObject({ offerId: first.offerId, mechanicId: near.userId, by: "staff" });
    const audit = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, desk.userId), eq(adminAuditLog.action, "booking.offer")));
    expect(audit.find((a) => a.targetId === stale)?.payload).toEqual({ mechanicId: near.userId, offerId: first.offerId });

    const second = await adminOffer(desk, stale, far.userId);
    const offers = await db.select().from(bookingOffers).where(eq(bookingOffers.bookingId, stale)).orderBy(bookingOffers.offeredAt, bookingOffers.id);
    expect(offers.map((o) => [o.mechanicId, o.status])).toEqual([
      [near.userId, "withdrawn"],
      [far.userId, "offered"],
    ]);
    const withdrawn = await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, stale), eq(bookingEvents.event, "offer_withdrawn")));
    expect(withdrawn[0]!.payload).toMatchObject({ reason: "staff_offer", mechanicId: near.userId });

    // Rejecting it runs a normal dispatch round (one attempt).
    await respondOffer(far, second.offerId, false);
    const rejected = (await db.select().from(bookings).where(eq(bookings.id, stale)))[0]!;
    expect(rejected.dispatchAttempts).toBe(before.dispatchAttempts + 1);
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(and(eq(bookingOffers.bookingId, stale), eq(bookingOffers.status, "offered")));
  });

  it("refuses what it can't do", async () => {
    await rejects(adminOffer(finance, stale, near.userId), "FORBIDDEN");
    await rejects(adminOffer(desk, "not-a-uuid", near.userId), "NOT_FOUND");
    await rejects(adminOffer(desk, stale, "not-a-uuid"), "NOT_FOUND");
    await rejects(adminOffer(elsewhere, stale, near.userId), "NOT_FOUND"); // another city's booking
    await rejects(adminOffer(desk, stale, outside.userId), "NOT_FOUND"); // a technician outside their cities
    await rejects(adminOffer(desk, unpinned, near.userId), "NOT_ALLOWED"); // no pin
    await rejects(adminOffer(desk, atRisk, near.userId), "NOT_ALLOWED"); // already assigned
    await rejects(adminOffer(desk, stale, offline.userId), "MECHANIC_UNAVAILABLE");
    await rejects(adminOffer(desk, stale, noSkill.userId), "MECHANIC_NO_SKILL");
    await rejects(adminOffer(desk, stale, busy.userId), "MECHANIC_BUSY");

    const pending = await createTestMechanic("pending_review", [acId]);
    users.push(pending.userId);
    await db.update(mechanics).set({ baseCity: CITY }).where(eq(mechanics.id, pending.userId));
    await rejects(adminOffer(desk, stale, pending.userId), "MECHANIC_NOT_APPROVED");

    // An old location counts as offline for offers.
    await db.update(mechanicLocations).set({ updatedAt: new Date(Date.now() - 60 * MIN) }).where(eq(mechanicLocations.mechanicId, far.userId));
    await rejects(adminOffer(desk, stale, far.userId), "MECHANIC_UNAVAILABLE");
    await db.update(mechanicLocations).set({ updatedAt: new Date() }).where(eq(mechanicLocations.mechanicId, far.userId));

    await db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, unpinned));
    await rejects(adminOffer(desk, unpinned, near.userId), "INVALID_TRANSITION");
  });
});
