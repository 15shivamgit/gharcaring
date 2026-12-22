import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq, inArray, min } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, bookingEvents, bookingOffers, bookings, mechanicLocations, mechanics, serviceCategories } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getAllSettings, getSettingsForAdmin } from "@/lib/data/settings";
import { createBooking } from "@/lib/services/bookings";
import { respondOffer, restartFutureDispatch } from "@/lib/services/dispatch";
import { alertUnassignedBookings } from "@/lib/services/alerts";
import { saveSettings, SettingsError } from "@/lib/services/settings";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { closeServiceArea, createTestMechanic, createTestUser, deleteTestUsers, openServiceArea } from "./helpers";

// P4-T10: the admin Settings save (rules, concurrency, audit; a new offer timeout reaches new
// offers), the unassigned-booking alert job, and the daily restart of future dispatch.

const db = requireDb();
const users: string[] = [];
const fileMechanics: string[] = [];
const fileBookings: string[] = [];
const KM = 1 / 111.045;
// Away from the other dispatch tests (250, 260) and the usual Begusarai pin.
const BASE = { lat: 25.2, lng: 86.25 };
const MIN = 60_000;

let admin: Actor;
let acId: string;

async function refused(p: Promise<unknown>, code: ErrorCode, keys?: string[]) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code && (!keys || (e instanceof SettingsError && JSON.stringify(e.keys) === JSON.stringify(keys))));
}

async function tech(km: number) {
  const m = await createTestMechanic("approved", [acId]);
  users.push(m.userId);
  fileMechanics.push(m.userId);
  await db.update(mechanics).set({ isOnline: true, onlineSince: new Date() }).where(eq(mechanics.id, m.userId));
  await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: BASE.lat + km * KM, lng: BASE.lng, updatedAt: new Date() });
  return m;
}

async function book({ pin = true, now = new Date(), date = addDays(todayIST(), 1) }: { pin?: boolean; now?: Date; date?: string } = {}) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 4", area: "Barauni", city: "Begusarai", pincode: "851112", ...(pin ? BASE : {}) });
  const { id } = await createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: date, timeSlot: "09_12", issueTags: ["Not cooling"] }, { now });
  fileBookings.push(id);
  return id;
}

const eventsOf = async (id: string) => (await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(bookingEvents.id)).map((e) => ({ event: e.event, payload: e.payload }));
const bookingRow = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;

let area: string | undefined;

beforeAll(async () => {
  area = await openServiceArea(BASE); // P4-T05: booking at BASE needs an area there
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  const a = await createTestUser("admin");
  users.push(a.userId);
  admin = a;
});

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
  await closeServiceArea(area);
  await deleteTestUsers(users);
  await closeDb();
});

describe("saveSettings", () => {
  it("only admins; unknown keys, bad values and broken cross-field rules are refused with the keys", async () => {
    const s = await getAllSettings();
    const customer = await createTestUser("customer");
    users.push(customer.userId);
    await refused(saveSettings(customer, { offer_timeout_seconds: { from: s.offer_timeout_seconds, to: 120 } }), "FORBIDDEN");
    await refused(getSettingsForAdmin(customer), "FORBIDDEN");
    await refused(saveSettings(admin, {}), "VALIDATION");
    await refused(saveSettings(admin, { not_a_setting: { from: 1, to: 2 } }), "VALIDATION", ["not_a_setting"]);
    await refused(
      saveSettings(admin, { offer_timeout_seconds: { from: s.offer_timeout_seconds, to: 10 }, slots_enabled: { from: s.slots_enabled, to: [] } }),
      "VALIDATION",
      ["offer_timeout_seconds", "slots_enabled"],
    );
    await refused(
      saveSettings(admin, { dispatch_score_weights: { from: s.dispatch_score_weights, to: { distance: 0, rating: 0, acceptance: 0, inHouse: 0.5 } } }),
      "VALIDATION",
      ["dispatch_score_weights"],
    );
    // Free scrap pickups (P8-T18) are left out of the lowest visit fee.
    const [{ lowest }] = (await db.select({ lowest: min(serviceCategories.inspectionFeePaise) }).from(serviceCategories).where(and(eq(serviceCategories.isActive, true), eq(serviceCategories.kind, "repair")))) as [{ lowest: number }];
    await refused(saveSettings(admin, { late_cancel_fee_paise: { from: s.late_cancel_fee_paise, to: Number(lowest) + 100 } }), "VALIDATION", ["late_cancel_fee_paise"]);
    expect(await getAllSettings()).toEqual(s); // nothing saved
  });

  it("refuses a key someone changed since the form loaded; saves the rest with a before/after audit row", async () => {
    const s = await getAllSettings();
    try {
      await refused(saveSettings(admin, { warranty_days: { from: s.warranty_days + 1, to: 45 } }), "SETTINGS_CHANGED", ["warranty_days"]);
      expect((await getAllSettings()).warranty_days).toBe(s.warranty_days);

      await saveSettings(admin, { warranty_days: { from: s.warranty_days, to: 45 }, partner_review_days: { from: s.partner_review_days, to: 3 } });
      expect(await getAllSettings()).toMatchObject({ warranty_days: 45, partner_review_days: 3 });
      const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, admin.userId), eq(adminAuditLog.targetId, "warranty_days"))).orderBy(desc(adminAuditLog.id)).limit(1);
      expect(audit).toMatchObject({ action: "setting.update", targetTable: "app_settings", payload: { before: s.warranty_days, after: 45 } });

      // The same form, saved again with its old values, now conflicts.
      await refused(saveSettings(admin, { warranty_days: { from: s.warranty_days, to: 60 } }), "SETTINGS_CHANGED", ["warranty_days"]);
    } finally {
      const now = await getAllSettings();
      await saveSettings(admin, { warranty_days: { from: now.warranty_days, to: s.warranty_days }, partner_review_days: { from: now.partner_review_days, to: s.partner_review_days } });
    }
  });

  it("a new offer timeout applies to the next offers", async () => {
    const s = await getAllSettings();
    await saveSettings(admin, { offer_timeout_seconds: { from: s.offer_timeout_seconds, to: 120 } });
    try {
      const a = await tech(1);
      const id = await book();
      const [offer] = await db.select().from(bookingOffers).where(and(eq(bookingOffers.bookingId, id), eq(bookingOffers.mechanicId, a.userId)));
      expect(offer!.expiresAt.getTime() - offer!.offeredAt.getTime()).toBe(120_000);
    } finally {
      await saveSettings(admin, { offer_timeout_seconds: { from: 120, to: s.offer_timeout_seconds } });
    }
  });
});

describe("alertUnassignedBookings", () => {
  it("alerts once per booking that waited 10 minutes or that dispatch gave up on, with the reason", async () => {
    const now = new Date();
    const stalePinless = await book({ pin: false, now: new Date(now.getTime() - 11 * MIN) });
    const fresh = await book({ pin: false, now });
    const gaveUp = await book({ now }); // nobody online near BASE: round 1 found nobody
    const max = (await getAllSettings()).max_dispatch_attempts;
    await db.update(bookings).set({ dispatchAttempts: max, dispatchRetryAt: null }).where(eq(bookings.id, gaveUp));

    const first = await alertUnassignedBookings({ now });
    expect(first.alerted).toBeGreaterThanOrEqual(2);
    const alertOf = async (id: string) => (await eventsOf(id)).filter((e) => e.event === "unassigned_alert");
    expect(await alertOf(stalePinless)).toEqual([{ event: "unassigned_alert", payload: { reason: "no_pin", minutesWaiting: 11 } }]);
    expect(await alertOf(gaveUp)).toEqual([{ event: "unassigned_alert", payload: { reason: "exhausted", minutesWaiting: 0 } }]);
    expect(await alertOf(fresh)).toEqual([]);

    // Again, later: no second alert for the same bookings; the fresh one is now due.
    await alertUnassignedBookings({ now: new Date(now.getTime() + 11 * MIN) });
    expect(await alertOf(stalePinless)).toHaveLength(1);
    expect(await alertOf(gaveUp)).toHaveLength(1);
    expect(await alertOf(fresh)).toHaveLength(1);
  });
});

describe("restartFutureDispatch", () => {
  it("gives future bookings dispatch gave up on a new cycle, in which earlier mechanics may be asked again", async () => {
    const a = await tech(1);
    const t0 = new Date();
    const id = await book({ now: t0 });
    const [offer] = await db.select().from(bookingOffers).where(eq(bookingOffers.bookingId, id));
    expect(offer!.mechanicId).toBe(a.userId);
    await respondOffer(a, offer!.id, false, { now: t0 }); // → round 2 finds nobody (A was asked)
    const max = (await getAllSettings()).max_dispatch_attempts;
    await db.update(bookings).set({ dispatchAttempts: max, dispatchRetryAt: null }).where(eq(bookings.id, id));

    // A past-dated one is left to staff.
    const past = await book({ now: t0 });
    await db.update(bookings).set({ scheduledDate: addDays(todayIST(t0), -1), dispatchAttempts: max, dispatchRetryAt: null }).where(eq(bookings.id, past));

    const at = new Date(t0.getTime() + 5 * MIN);
    const result = await restartFutureDispatch({ now: at });
    expect(result.restarted).toBeGreaterThanOrEqual(1);
    const row = await bookingRow(id);
    expect(row).toMatchObject({ status: "pending", dispatchAttempts: 1, dispatchRetryAt: null });
    expect(row.dispatchCycleAt?.getTime()).toBe(at.getTime());
    const events = (await eventsOf(id)).map((e) => e.event);
    expect(events.slice(-2)).toEqual(["dispatch_restarted", "offer_sent"]);
    const open = await db.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, id));
    expect(open[0]?.mechanicId).toBe(a.userId); // asked again in the new cycle

    expect((await eventsOf(past)).map((e) => e.event)).not.toContain("dispatch_restarted");
    // Safe to run twice: the booking is mid-cycle now.
    await restartFutureDispatch({ now: at });
    expect((await eventsOf(id)).filter((e) => e.event === "dispatch_restarted")).toHaveLength(1);
  });
});
