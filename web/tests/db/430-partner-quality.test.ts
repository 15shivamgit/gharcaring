import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookingEvents, bookingOffers, bookings, mechanicActions, mechanicLocations, mechanics, notifications, reviews } from "@/lib/db/schema";
import { addDays, istInstant } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { setSetting } from "@/lib/data/settings";
import {
  countPartnersBelowThresholds,
  getOwnQualityNotice,
  getPartnerPerformance,
  listMechanicActions,
  listPartnerQuality,
} from "@/lib/data/mechanic-performance";
import { createBooking } from "@/lib/services/bookings";
import { adminAssign } from "@/lib/services/admin-bookings";
import { adminOffer, advanceDispatch, respondOffer } from "@/lib/services/dispatch";
import { acknowledgeWarning, endMechanicPause, pauseMechanic, warnMechanic } from "@/lib/services/mechanic-quality";
import { setMechanicStatus } from "@/lib/services/mechanics";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { closeServiceArea, createTestMechanic, createTestStaff, createTestUser, deleteTestUsers, openServiceArea } from "./helpers";

// AC-T06 (09 §6.3): partner performance over 30 days (metrics match sample data, city averages,
// thresholds), and the quality actions — a pause keeps offers away until it ends, a warning shows
// in the partner app until acknowledged, and every action is in the history and the audit log.

const db = requireDb();
const users: string[] = [];
const CITY = `QA-${Math.random().toString(36).slice(2, 8)}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// An hour ahead, so rows created during the run are inside the window too.
const NOW = new Date(Date.now() + HOUR);
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const KM = 1 / 111.045;
// Far from the other files' test pins, so nobody else's technicians are in range.
const PIN = { lat: 25.05, lng: 86.55 };

let acId: string;
let admin: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function customer(pin: { lat: number; lng: number } | null = null) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 9, Near Hanuman Mandir", area: "Bakhri", city: "Begusarai", pincode: "851111", ...(pin ?? {}) });
  return { ...c, addressId: address.id };
}

/** A booking by a new customer (there's a daily limit), then changed straight in MySQL. */
async function booking(set: Record<string, unknown> = {}, pin: { lat: number; lng: number } | null = null) {
  const c = await customer(pin);
  const { id } = await createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: addDays(todayIST(), 1), timeSlot: "09_12", issueTags: ["Not cooling"] });
  if (Object.keys(set).length) await db.update(bookings).set({ dispatchRetryAt: null, ...set }).where(eq(bookings.id, id));
  return { id, customerId: c.userId };
}

async function technician(city = CITY) {
  const t = await createTestMechanic("approved", [acId]);
  users.push(t.userId);
  await db.update(mechanics).set({ baseCity: city }).where(eq(mechanics.id, t.userId));
  return t;
}

/** Online, with a fresh location `km` north of the pin. */
async function online(id: string, km: number, at = new Date()) {
  await db.update(mechanics).set({ isOnline: true, onlineSince: at }).where(eq(mechanics.id, id));
  await db.delete(mechanicLocations).where(eq(mechanicLocations.mechanicId, id));
  await db.insert(mechanicLocations).values({ mechanicId: id, lat: PIN.lat + km * KM, lng: PIN.lng, updatedAt: at });
}

const offer = (bookingId: string, mechanicId: string, status: "offered" | "accepted" | "rejected" | "expired" | "withdrawn", offeredAt: Date, respondSeconds: number | null, expiresAt = new Date(offeredAt.getTime() + 90_000)) =>
  db.insert(bookingOffers).values({
    id: uuidv7(),
    bookingId,
    mechanicId,
    status,
    distanceM: 900,
    offeredAt,
    expiresAt,
    respondedAt: respondSeconds === null ? null : new Date(offeredAt.getTime() + respondSeconds * 1000),
  });

const event = (bookingId: string, name: string, payload: Record<string, unknown>, createdAt = ago(DAY)) =>
  db.insert(bookingEvents).values({ bookingId, actorType: "admin", event: name, payload, createdAt });

let area: string | undefined;

beforeAll(async () => {
  area = await openServiceArea(PIN); // P4-T05: booking at PIN needs an area there
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  users.push(admin.userId);
});

afterAll(async () => {
  await closeServiceArea(area);
  await setSetting(admin, "quality_min_sample", 5);
  await deleteTestUsers(users);
  await closeDb();
});

describe("performance metrics (30 days)", () => {
  let a: Actor;
  let b: Actor;

  beforeAll(async () => {
    a = await technician();
    b = await technician();
    const x = await booking(); // offers and events hang off any booking
    const y = await booking(); // one open offer per booking
    // Offers to A: accepted in 20 s, rejected in 40 s, expired, one left `offered` past its expiry
    // (= expired) — 4 received. Not counted: still open, withdrawn, and one 31 days ago.
    await offer(x.id, a.userId, "accepted", ago(2 * DAY), 20);
    await offer(x.id, a.userId, "rejected", ago(3 * DAY), 40);
    await offer(x.id, a.userId, "expired", ago(4 * DAY), null);
    await offer(x.id, a.userId, "offered", ago(5 * DAY), null);
    await offer(y.id, a.userId, "offered", ago(30_000), null, new Date(NOW.getTime() + 60_000));
    await offer(x.id, a.userId, "withdrawn", ago(DAY), 5);
    await offer(x.id, a.userId, "accepted", ago(31 * DAY), 10);
    await offer(x.id, b.userId, "accepted", ago(DAY), 60);
    // Moves: A assigned 3 times, then reassigned to B once and unassigned once (2 drops); one old drop.
    for (let i = 0; i < 3; i++) await event(x.id, "assigned", { mechanicId: a.userId });
    await event(x.id, "reassigned", { mechanicId: b.userId, previousMechanicId: a.userId });
    await event(x.id, "unassigned", { previousMechanicId: a.userId });
    await event(x.id, "unassigned", { previousMechanicId: a.userId }, ago(40 * DAY));
    // Arrivals: one before the slot ended, one after (3 days ago, the 9–12 slot).
    const day = addDays(todayIST(), -3);
    await booking({ mechanicId: a.userId, status: "arrived", scheduledDate: day, timeSlot: "09_12", arrivedAt: istInstant(day, 11) });
    await booking({ mechanicId: a.userId, status: "arrived", scheduledDate: day, timeSlot: "09_12", arrivedAt: istInstant(day, 13) });
    // Two completed jobs with reviews 5 and 3 (a hidden 1 doesn't count); one got a warranty re-visit.
    const done1 = await booking({ mechanicId: a.userId, status: "completed", completedAt: ago(6 * DAY) });
    const done2 = await booking({ mechanicId: a.userId, status: "completed", completedAt: ago(7 * DAY) });
    const hidden = await booking({ mechanicId: a.userId, status: "cancelled" });
    await db.insert(reviews).values([
      { bookingId: done1.id, customerId: done1.customerId, mechanicId: a.userId, rating: 5, tags: [], createdAt: ago(5 * DAY) },
      { bookingId: done2.id, customerId: done2.customerId, mechanicId: a.userId, rating: 3, tags: [], createdAt: ago(6 * DAY) },
      { bookingId: hidden.id, customerId: hidden.customerId, mechanicId: a.userId, rating: 1, tags: [], isHidden: true, createdAt: ago(DAY) },
    ]);
    await booking({ parentBookingId: done1.id, isWarrantyRevisit: true, createdAt: ago(2 * DAY) });
    // One estimate above the rate card.
    await booking({ mechanicId: a.userId, status: "in_repair", flags: sql`JSON_ARRAY('estimate_out_of_range')`, createdAt: ago(DAY) });
  });

  it("match the sample data, next to the city average (ratios of totals)", async () => {
    const perf = await getPartnerPerformance(admin, a.userId, { now: NOW });
    expect(perf.counts).toEqual({
      offers: 4,
      accepted: 1,
      responded: 2,
      responseSeconds: 60,
      assigned: 3,
      dropped: 2,
      arrivals: 2,
      onTime: 1,
      ratings: 2,
      ratingTotal: 8,
      completed: 2,
      revisits: 1,
      outOfRange: 1,
      complaints: 0,
    });
    expect(perf.metrics).toEqual({ acceptance: 25, responseSeconds: 30, drop: 67, onTime: 50, rating: 4, complaints: 0, revisit: 50, outOfRange: 1, jobs: 2 });
    // With the default sample size (5) nothing is judged yet.
    expect(perf.flags).toEqual([]);
    expect(perf.city).toBe(CITY);
    // City: A + B → 5 offers / 2 accepted, 4 assigned / 2 dropped.
    expect(perf.cityAverage).toMatchObject({ acceptance: 40, drop: 50, responseSeconds: 40 });
  });

  it("the Quality list: both technicians, the city average and, with a smaller sample size, the flags and the dashboard count", async () => {
    let list = await listPartnerQuality(admin, { city: CITY, now: NOW });
    expect(list.rows.map((r) => r.id).sort()).toEqual([a.userId, b.userId].sort());
    expect(list.cityAverages.get(CITY)).toMatchObject({ acceptance: 40, drop: 50 });
    expect(await countPartnersBelowThresholds(admin, { city: CITY, now: NOW })).toBe(0);

    await setSetting(admin, "quality_min_sample", 1);
    list = await listPartnerQuality(admin, { city: CITY, now: NOW });
    expect(list.rows.find((r) => r.id === a.userId)!.flags).toEqual(["drop", "acceptance", "onTime"]);
    expect(list.rows.find((r) => r.id === b.userId)!.flags).toEqual([]);
    expect(await countPartnersBelowThresholds(admin, { city: CITY, now: NOW })).toBe(1);
    await setSetting(admin, "quality_min_sample", 5);
  });

  it("staff see only their cities; customers and technicians can't read it", async () => {
    const elsewhere = await createTestStaff("ops_agent", ["Patna"]);
    const here = await createTestStaff("field_agent", [CITY]);
    users.push(elsewhere.userId, here.userId);
    expect((await listPartnerQuality(elsewhere, { city: CITY, now: NOW })).rows).toEqual([]);
    expect((await listPartnerQuality(elsewhere, { now: NOW })).rows.some((r) => r.city === CITY)).toBe(false);
    await rejects(getPartnerPerformance(elsewhere, a.userId, { now: NOW }), "NOT_FOUND");
    expect((await getPartnerPerformance(here, a.userId, { now: NOW })).metrics.acceptance).toBe(25);
    await rejects(getPartnerPerformance(here, "not-a-uuid"), "NOT_FOUND");
    await rejects(listPartnerQuality(a), "FORBIDDEN");
    expect(await countPartnersBelowThresholds(a)).toBe(0);
    await rejects(getPartnerPerformance(a, a.userId), "FORBIDDEN");
  });
});

describe("pause from dispatch", () => {
  it("a paused technician gets no offers until the pause ends; staff offers are refused, Assign still works", async () => {
    const p = await technician();
    await online(p.userId, 1);
    await pauseMechanic(admin, p.userId, { length: "4h", reason: "Dropped three jobs this week" });
    const [row] = await db.select({ until: mechanics.dispatchPausedUntil }).from(mechanics).where(eq(mechanics.id, p.userId));
    expect(row!.until!.getTime() - Date.now()).toBeGreaterThan(4 * HOUR - 60_000);

    // Creating the booking ran a round already: nobody to offer it to.
    const bk = await booking({}, PIN);
    expect(await db.select().from(bookingOffers).where(eq(bookingOffers.bookingId, bk.id))).toEqual([]);
    await rejects(adminOffer(admin, bk.id, p.userId), "MECHANIC_PAUSED");

    // After the pause: the next round (5 h later, with a fresh location) offers it to them.
    const later = new Date(Date.now() + 5 * HOUR);
    await online(p.userId, 1, later);
    expect(await advanceDispatch(bk.id, { now: later })).toMatchObject({ outcome: "offered", mechanicId: p.userId });

    // Staff can still assign a paused technician directly.
    await db.update(mechanics).set({ dispatchPausedUntil: new Date(Date.now() + HOUR) }).where(eq(mechanics.id, p.userId));
    const other = await booking({}, PIN);
    await expect(adminAssign(admin, other.id, { mechanicId: p.userId })).resolves.toMatchObject({ changed: true });
    await db.update(mechanics).set({ isOnline: false, onlineSince: null }).where(eq(mechanics.id, p.userId));
  });

  it("pausing withdraws the offer on their screen and the booking moves on; an accept while paused is refused", async () => {
    const first = await technician();
    const second = await technician();
    await online(first.userId, 0.5);
    await online(second.userId, 2);
    // Creating the booking offers it to the nearest one at once.
    const bk = await booking({}, PIN);
    const [offered] = await db.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, bk.id));
    expect(offered!.mechanicId).toBe(first.userId);
    const firstOffer = offered!.id;

    await pauseMechanic(admin, first.userId, { length: "1d", reason: "Late to every job this week" });
    const [old] = await db.select().from(bookingOffers).where(eq(bookingOffers.id, firstOffer));
    expect(old!.status).toBe("withdrawn");
    const [next] = await db.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, bk.id));
    expect(next!.mechanicId).toBe(second.userId);

    // Paused straight in MySQL while an offer is open (a race): accepting is refused.
    await db.update(mechanics).set({ dispatchPausedUntil: new Date(Date.now() + HOUR) }).where(eq(mechanics.id, second.userId));
    await rejects(respondOffer(second, next!.id, true), "OFFER_NO_LONGER_AVAILABLE");
    const [after] = await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, bk.id));
    expect(after!.status).toBe("pending");
    await db.update(mechanics).set({ isOnline: false, onlineSince: null }).where(inArray(mechanics.id, [first.userId, second.userId]));
  });

  it("ending a pause early; the partner is told; rules and permissions", async () => {
    const p = await technician();
    await pauseMechanic(admin, p.userId, { length: "7d", reason: "Customer complaints this week" });
    expect((await getOwnQualityNotice(p)).pausedUntil).not.toBeNull();
    const [note] = await db.select().from(notifications).where(and(eq(notifications.userId, p.userId), eq(notifications.type, "dispatch_paused")));
    expect(note!.params).toMatchObject({ until_en: expect.any(String), until_hi: expect.any(String) });

    await endMechanicPause(admin, p.userId);
    const [row] = await db.select({ until: mechanics.dispatchPausedUntil }).from(mechanics).where(eq(mechanics.id, p.userId));
    expect(row!.until).toBeNull();
    expect((await getOwnQualityNotice(p)).pausedUntil).toBeNull();
    await rejects(endMechanicPause(admin, p.userId), "NOT_ALLOWED");

    await rejects(pauseMechanic(admin, p.userId, { length: "2h", reason: "Wrong length" }), "VALIDATION");
    await rejects(pauseMechanic(admin, p.userId, { length: "1d", reason: "no" }), "VALIDATION");
    const agent = await createTestStaff("ops_agent", [CITY]);
    const managerElsewhere = await createTestStaff("ops_manager", ["Patna"]);
    users.push(agent.userId, managerElsewhere.userId);
    await rejects(pauseMechanic(agent, p.userId, { length: "1d", reason: "Not my call to make" }), "FORBIDDEN");
    await rejects(pauseMechanic(managerElsewhere, p.userId, { length: "1d", reason: "Another city's partner" }), "NOT_FOUND");
    const applicant = await createTestMechanic("pending_review", [acId]);
    users.push(applicant.userId);
    await rejects(pauseMechanic(admin, applicant.userId, { length: "1d", reason: "Not approved yet" }), "NOT_ALLOWED");
    await rejects(pauseMechanic(admin, "nope", { length: "1d", reason: "Not a real id" }), "NOT_FOUND");
  });
});

describe("warnings and the history", () => {
  it("the warning shows on partner home until they tap I understand; only theirs; with a notification", async () => {
    const w = await technician();
    const other = await technician();
    const { id } = await warnMechanic(admin, w.userId, { reason: "  Please reach customers within the time slot.  " });
    const notice = await getOwnQualityNotice(w);
    expect(notice.warning).toMatchObject({ id, reason: "Please reach customers within the time slot." });
    const [note] = await db.select().from(notifications).where(and(eq(notifications.userId, w.userId), eq(notifications.type, "quality_warning")));
    expect(note!.params).toMatchObject({ reason: "Please reach customers within the time slot." });

    expect(await acknowledgeWarning(other, id)).toBe(false);
    expect(await acknowledgeWarning(w, id)).toBe(true);
    expect(await acknowledgeWarning(w, id)).toBe(false);
    expect((await getOwnQualityNotice(w)).warning).toBeNull();
    await rejects(acknowledgeWarning(admin, id), "FORBIDDEN");
    await rejects(acknowledgeWarning(w, "nope"), "NOT_FOUND");
    await rejects(getOwnQualityNotice(admin), "FORBIDDEN");
    await rejects(warnMechanic(admin, w.userId, { reason: "bad" }), "VALIDATION");
  });

  it("warning, pause, end pause, suspend and reinstate are all in the history (newest first) and the audit log", async () => {
    const h = await technician();
    await warnMechanic(admin, h.userId, { reason: "Rude to a customer on the phone" });
    await pauseMechanic(admin, h.userId, { length: "4h", reason: "Until we talk to him" });
    await endMechanicPause(admin, h.userId, { reason: "Talked it through" });
    await setMechanicStatus(admin, h.userId, "suspended", "Repeated complaints this month");
    await setMechanicStatus(admin, h.userId, "approved");
    const history = await listMechanicActions(admin, h.userId);
    expect(history.map((a) => a.type)).toEqual(["reinstate", "suspend", "unpause", "pause", "warning"]);
    expect(history.find((a) => a.type === "pause")!.until).toBeInstanceOf(Date);
    expect(history.find((a) => a.type === "unpause")!.reason).toBe("Talked it through");
    expect(history.every((a) => a.byName !== null)).toBe(true);
    const audit = await db.select({ action: adminAuditLog.action }).from(adminAuditLog).where(eq(adminAuditLog.targetId, h.userId));
    expect(audit.map((r) => r.action).sort()).toEqual(["mechanic.pause", "mechanic.reinstate", "mechanic.suspend", "mechanic.unpause", "mechanic.warn"]);
    const stored = await db.select({ type: mechanicActions.type }).from(mechanicActions).where(eq(mechanicActions.mechanicId, h.userId));
    expect(stored).toHaveLength(5);

    const elsewhere = await createTestStaff("ops_agent", ["Patna"]);
    users.push(elsewhere.userId);
    await rejects(listMechanicActions(elsewhere, h.userId), "NOT_FOUND");
    await rejects(listMechanicActions(admin, "nope"), "NOT_FOUND");
    await rejects(listMechanicActions(h, h.userId), "FORBIDDEN");
  });
});
