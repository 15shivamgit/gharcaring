import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookingOtps, bookings, files, mechanicDocuments, mechanicLocations, mechanics, payments, reviews } from "@/lib/db/schema";
import { addDays, istInstant } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { dashboardScope, getAdminDashboard } from "@/lib/data/admin-dashboard";
import { getCollectionsToday, getFieldAgentBoard, getPartnersNow, getRevenue, getTodayBreakdown, getWeeklyTrends } from "@/lib/data/admin-dashboard-widgets";
import { createBooking } from "@/lib/services/bookings";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T03 (09 §4 "Dashboard v2"): the widgets' numbers, in a city of this file's own, by permission.

const db = requireDb();
const users: string[] = [];
const CITY = `DB-${Math.random().toString(36).slice(2, 8)}`;
// Fixed at noon IST so "today", "last week" and the slots don't move while the file runs.
const today = todayIST();
const NOW = istInstant(today, 12);
const lastWeek = addDays(today, -7);
/** `date` at h:mm India time. */
const at = (date: string, h: number, m = 0) => new Date(istInstant(date, h).getTime() + m * 60_000);

let acId: string;
let admin: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** A booking (by a new customer: there's a daily limit) in CITY on `date`, then moved to `status` (and anything else) straight in MySQL. */
async function booking(date: string, status: string, set: Record<string, unknown> = {}) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 9, Near Hanuman Mandir", area: "Bakhri", city: "Begusarai", pincode: "851111" });
  const customer = { ...c, addressId: address.id };
  const { id } = await createBooking(customer, { categoryId: acId, addressId: customer.addressId, scheduledDate: addDays(todayIST(), 1), timeSlot: "09_12", issueTags: ["Not cooling"] });
  await db
    .update(bookings)
    .set({ scheduledDate: date, status: status as never, dispatchRetryAt: null, addressSnapshot: sql`JSON_SET(${bookings.addressSnapshot}, '$.city', ${CITY})`, ...set })
    .where(eq(bookings.id, id));
  return id;
}

const pay = (bookingId: string, amountPaise: number, at: Date, { method = "cash", status = "captured" } = {}) =>
  db.insert(payments).values({ id: uuidv7(), bookingId, amountPaise, method: method as never, status: status as never, paidTo: "mechanic", createdAt: at });

async function technician(online: boolean, located: Date | null) {
  const t = await createTestMechanic("approved", [acId]);
  users.push(t.userId);
  await db.update(mechanics).set({ baseCity: CITY, isOnline: online, onlineSince: online ? NOW : null }).where(eq(mechanics.id, t.userId));
  if (located) await db.insert(mechanicLocations).values({ mechanicId: t.userId, lat: 25.4, lng: 86.1, updatedAt: located });
  return t;
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  users.push(admin.userId);
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("the city filter", () => {
  it("narrows to a city inside the staff member's scope, never outside it", async () => {
    const desk = await createTestStaff("ops_agent", [CITY]);
    users.push(desk.userId);
    expect(dashboardScope(admin, CITY)).toEqual([CITY]);
    expect(dashboardScope(admin, null)).toBeNull();
    expect(dashboardScope(desk, "Patna")).toEqual([CITY]);
    expect(dashboardScope(desk, CITY)).toEqual([CITY]);
  });
});

describe("tiles, last week and the new attention lists", () => {
  it("counts today and the same weekday last week; lists locked start codes and estimates above the rate card", async () => {
    await booking(today, "pending");
    await booking(today, "completed");
    await booking(lastWeek, "completed");
    await booking(lastWeek, "cancelled");
    await booking(lastWeek, "cancelled");
    const locked = await booking(today, "arrived");
    await db.update(bookingOtps).set({ attempts: 5 }).where(eq(bookingOtps.bookingId, locked));
    const tries = await booking(today, "arrived"); // 4 wrong tries: not locked yet
    await db.update(bookingOtps).set({ attempts: 4 }).where(eq(bookingOtps.bookingId, tries));
    const above = await booking(today, "estimate_sent", { flags: ["estimate_out_of_range"] });
    await booking(today, "completed", { flags: ["estimate_out_of_range"] }); // finished: off the list

    const board = await getAdminDashboard(admin, { now: NOW, city: CITY });
    expect(board.kpis).toEqual({ total: 6, pending: 1, inProgress: 3, completed: 2, cancelled: 0 });
    expect(board.lastWeek).toEqual({ total: 3, pending: 0, inProgress: 0, completed: 1, cancelled: 2 });
    expect(board.lastWeekDay).toBe(lastWeek);
    expect(board.otpLocked.map((b) => b.id)).toEqual([locked]);
    expect(board.outOfRange.map((b) => b.id)).toEqual([above]);
    expect(board.outOfRange[0]).toMatchObject({ city: CITY, category: { nameEn: expect.any(String) } });
  });
});

describe("revenue and collections", () => {
  it("captured payments only, by IST day and by method; payment.view only", async () => {
    const done = await booking(today, "completed");
    await pay(done, 50_000, istInstant(today, 10));
    await pay(done, 20_000, istInstant(today, 11), { method: "upi_direct" });
    await pay(done, 99_900, istInstant(today, 11), { status: "failed" });
    await pay(done, 30_000, istInstant(lastWeek, 15));
    await pay(done, 10_000, istInstant(addDays(today, -1), 23)); // 23:00 IST yesterday, still yesterday

    const revenue = await getRevenue(admin, { now: NOW, city: CITY });
    expect(revenue).toEqual({ today: 70_000, lastWeek: 30_000, days: [0, 0, 0, 0, 0, 10_000, 70_000] });
    expect(await getCollectionsToday(admin, { now: NOW, city: CITY })).toEqual([
      { method: "cash", n: 1, paise: 50_000 },
      { method: "upi_direct", n: 1, paise: 20_000 },
    ]);

    const desk = await createTestStaff("ops_agent", [CITY]);
    users.push(desk.userId);
    await rejects(getRevenue(desk), "FORBIDDEN");
    await rejects(getCollectionsToday(desk), "FORBIDDEN");
  });
});

describe("partners now", () => {
  it("online / on a job / offline, and dots only for active technicians with a fresh location", async () => {
    const before = await getPartnersNow(admin, { now: NOW, city: CITY });
    await technician(true, NOW); // online, fresh
    await technician(true, new Date(NOW.getTime() - 60 * 60_000)); // online, location an hour old: no dot
    const busy = await technician(false, NOW); // on a job (offline switch doesn't matter)
    await booking(today, "on_the_way", { mechanicId: busy.userId });
    await technician(false, null); // offline

    const after = await getPartnersNow(admin, { now: NOW, city: CITY });
    expect(after.online - before.online).toBe(2);
    expect(after.onJob - before.onJob).toBe(1);
    expect(after.offline - before.offline).toBe(1);
    expect(after.dots.length - before.dots.length).toBe(2);
    expect(after.dots).toEqual(expect.arrayContaining([{ lat: 25.4, lng: 86.1, kind: "online" }, { lat: 25.4, lng: 86.1, kind: "job" }]));

    const field = await createTestStaff("field_agent", [CITY]);
    users.push(field.userId);
    await rejects(getPartnersNow(field), "FORBIDDEN");
  });
});

describe("today by service / city and this week", () => {
  it("today's bookings both ways; the week's bookings, rating, on time and time to assign", async () => {
    const city = `${CITY}-W`;
    const inWeek = async (date: string, status: string, set: Record<string, unknown> = {}) => {
      const id = await booking(date, status, set);
      await db.update(bookings).set({ addressSnapshot: sql`JSON_SET(${bookings.addressSnapshot}, '$.city', ${city})` }).where(eq(bookings.id, id));
      return id;
    };
    const a = await inWeek(today, "completed", { createdAt: istInstant(addDays(today, -1), 8) });
    const b = await inWeek(addDays(today, -2), "completed", { createdAt: istInstant(addDays(today, -2), 8) });
    await inWeek(addDays(today, -6), "cancelled");
    await inWeek(addDays(today, -7), "cancelled"); // outside the 7 days

    const breakdown = await getTodayBreakdown(admin, { now: NOW, city });
    expect(breakdown.byCity).toEqual([{ city, n: 1 }]);
    expect(breakdown.byService).toEqual([expect.objectContaining({ id: acId, n: 1 })]);

    const tech = await technician(false, null);
    // a: assigned 10 min after booking, arrived 10:30 on a 09–12 slot (on time).
    // b: assigned 30 min after booking, arrived 12:30 on a 09–12 slot (late).
    await db.insert(bookingEvents).values([
      { bookingId: a, actorType: "system", event: "status", toStatus: "assigned", createdAt: at(addDays(today, -1), 8, 10) },
      { bookingId: a, actorType: "mechanic", event: "status", toStatus: "arrived", createdAt: at(today, 10, 30) },
      { bookingId: b, actorType: "system", event: "status", toStatus: "assigned", createdAt: at(addDays(today, -2), 8, 30) },
      { bookingId: b, actorType: "mechanic", event: "status", toStatus: "arrived", createdAt: at(addDays(today, -2), 12, 30) },
    ]);
    const customerOf = async (id: string) => (await db.select({ c: bookings.customerId }).from(bookings).where(eq(bookings.id, id)))[0]!.c;
    await db.insert(reviews).values([
      { bookingId: a, customerId: await customerOf(a), mechanicId: tech.userId, rating: 5, tags: [] },
      { bookingId: b, customerId: await customerOf(b), mechanicId: tech.userId, rating: 4, tags: [] },
    ]);

    const week = await getWeeklyTrends(admin, { now: NOW, city });
    expect(week.days).toHaveLength(7);
    expect(week.days.at(-1)).toBe(today);
    expect(week.counts).toEqual([1, 0, 0, 0, 1, 0, 1]);
    expect(week.total).toBe(3);
    expect(week).toMatchObject({ rating: 4.5, ratingCount: 2, onTimePercent: 50, arrivals: 2, avgAssignMinutes: 20 });

    await db.update(reviews).set({ isHidden: true }).where(eq(reviews.bookingId, b));
    expect(await getWeeklyTrends(admin, { now: NOW, city })).toMatchObject({ rating: 5, ratingCount: 1 });

    const empty = await getWeeklyTrends(admin, { now: NOW, city: `${CITY}-none` });
    expect(empty).toMatchObject({ total: 0, rating: null, ratingCount: 0, onTimePercent: null, avgAssignMinutes: null });

    const editor = await createTestStaff("content_editor");
    users.push(editor.userId);
    await rejects(getTodayBreakdown(editor), "FORBIDDEN");
    await rejects(getWeeklyTrends(editor), "FORBIDDEN");
  });
});

describe("field agent", () => {
  it("my onboardings this week, and applications in my cities with documents to review", async () => {
    const field = await createTestStaff("field_agent", [CITY]);
    users.push(field.userId);
    const before = await getFieldAgentBoard(field, { now: NOW });

    const mine = await createTestMechanic("pending_review");
    const old = await createTestMechanic("approved");
    users.push(mine.userId, old.userId);
    await db.update(mechanics).set({ onboardedBy: field.userId, baseCity: CITY }).where(eq(mechanics.id, mine.userId));
    await db.update(mechanics).set({ onboardedBy: field.userId, createdAt: istInstant(addDays(before.weekStart, -1), 12) }).where(eq(mechanics.id, old.userId));
    const fileId = uuidv7();
    await db.insert(files).values({ id: fileId, ownerId: mine.userId, kind: "mechanic_doc", path: `test/${fileId}.jpg`, mime: "image/jpeg", sizeBytes: 1 });
    await db.insert(mechanicDocuments).values({ id: uuidv7(), mechanicId: mine.userId, docType: "id_front", fileId });

    const board = await getFieldAgentBoard(field, { now: NOW });
    expect(board.onboardedCount).toBe(1);
    expect(board.onboarded.map((m) => [m.id, m.status])).toEqual([[mine.userId, "pending_review"]]);
    expect(board.pendingDocuments - before.pendingDocuments).toBe(1);

    const desk = await createTestStaff("ops_agent", [CITY]);
    users.push(desk.userId);
    await rejects(getFieldAgentBoard(desk), "FORBIDDEN");
  });
});
