import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, appSettings, bookingOffers, bookings, mechanicLocations, mechanics, profiles } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getDispatchQueue } from "@/lib/data/admin-dispatch";
import { setSetting } from "@/lib/data/settings";
import { createBooking } from "@/lib/services/bookings";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import { adminOffer, runDispatchSweep } from "@/lib/services/dispatch";
import { saveSettings } from "@/lib/services/settings";
import { setRole } from "@/lib/services/profiles";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { closeServiceArea, createTestMechanic, createTestStaff, createTestUser, deleteTestUsers, openServiceArea } from "./helpers";

// AC-T07 (09 §6.8, 06 §4/§10): the feature flags — auto-dispatch off, maintenance mode, partner
// sign-ups paused, new customers paused per city — and the settings save's permission check.

const db = requireDb();
const users: string[] = [];
const KM = 1 / 111.045;
// Away from the other files' pins, so only this file's technician is in range.
const BASE = { lat: 24.95, lng: 85.6 };
const CITY = `FF-${Math.random().toString(36).slice(2, 8)}`;
const FLAG_KEYS = ["auto_dispatch_enabled", "maintenance_mode", "partner_signups_enabled", "customer_signups_paused_cities"];
const tomorrow = () => addDays(todayIST(), 1);

let acId: string;
let admin: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function customer(pin: { lat: number; lng: number } | null = BASE) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 9, Near Hanuman Mandir", area: "Bakhri", city: "Begusarai", pincode: "851111", ...(pin ?? {}) });
  return { ...c, addressId: address.id };
}

const book = (c: Awaited<ReturnType<typeof customer>>, slot: "09_12" | "12_15" = "09_12") =>
  createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: tomorrow(), timeSlot: slot, issueTags: ["Not cooling"] });

let area: string | undefined;

beforeAll(async () => {
  area = await openServiceArea(BASE); // P4-T05: booking at BASE needs an area there
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  users.push(admin.userId);
});

// Every test starts from the defaults.
afterEach(async () => {
  await db.delete(appSettings).where(inArray(appSettings.key, FLAG_KEYS));
});

afterAll(async () => {
  await closeServiceArea(area);
  await db.delete(appSettings).where(inArray(appSettings.key, FLAG_KEYS));
  await deleteTestUsers(users);
  await closeDb();
});

describe("auto_dispatch_enabled", () => {
  it("off: a new booking gets no offer and waits in the queue ('manual'); staff Offer still works; on again → the sweep offers it", async () => {
    const tech = await createTestMechanic("approved", [acId]);
    users.push(tech.userId);
    await db.update(mechanics).set({ isOnline: true, onlineSince: new Date(), baseCity: CITY }).where(eq(mechanics.id, tech.userId));
    await db.insert(mechanicLocations).values({ mechanicId: tech.userId, lat: BASE.lat + 0.5 * KM, lng: BASE.lng, updatedAt: new Date() });
    const desk = await createTestStaff("ops_agent", [CITY]);
    users.push(desk.userId);

    await setSetting(admin, "auto_dispatch_enabled", false);
    const { id } = await book(await customer());
    // `city` comes from the address snapshot; move it to this file's city for the scoped desk.
    await db.update(bookings).set({ addressSnapshot: sql`JSON_SET(${bookings.addressSnapshot}, '$.city', ${CITY})` }).where(eq(bookings.id, id));
    expect(await db.select().from(bookingOffers).where(eq(bookingOffers.bookingId, id))).toEqual([]);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
    expect(row).toMatchObject({ status: "pending", dispatchAttempts: 0 });
    expect(row!.dispatchRetryAt).not.toBeNull();

    await runDispatchSweep();
    expect(await db.select().from(bookingOffers).where(eq(bookingOffers.bookingId, id))).toEqual([]);
    const queue = await getDispatchQueue(desk);
    expect(queue.autoDispatch).toBe(false);
    expect(queue.unassigned.find((b) => b.id === id)).toMatchObject({ reason: "manual" });

    // On again: the next sweep picks up the waiting booking.
    await db.update(bookings).set({ dispatchRetryAt: new Date(Date.now() - 1000) }).where(eq(bookings.id, id));
    await setSetting(admin, "auto_dispatch_enabled", true);
    await runDispatchSweep();
    const offers = await db.select().from(bookingOffers).where(and(eq(bookingOffers.bookingId, id), eq(bookingOffers.status, "offered")));
    expect(offers.map((o) => o.mechanicId)).toEqual([tech.userId]);
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(eq(bookingOffers.bookingId, id));

    // Off: staff can still offer it by hand.
    await setSetting(admin, "auto_dispatch_enabled", false);
    const offer = await adminOffer(desk, id, tech.userId);
    expect(offer.offerId).toBeTruthy();
    await db.update(bookingOffers).set({ status: "withdrawn" }).where(eq(bookingOffers.bookingId, id));
    await db.update(mechanics).set({ isOnline: false }).where(eq(mechanics.id, tech.userId));
  });
});

describe("maintenance_mode", () => {
  it("on: customers can't book (BOOKINGS_PAUSED); a staff phone booking still goes through", async () => {
    const c = await customer(null);
    await setSetting(admin, "maintenance_mode", true);
    await rejects(book(c), "BOOKINGS_PAUSED");
    expect(await db.select().from(bookings).where(eq(bookings.customerId, c.userId))).toEqual([]);

    const staff = await adminCreateBooking(admin, {
      phone: c.phone,
      fullName: "Ramesh Kumar",
      verbalConsent: true,
      addressId: c.addressId,
      source: "phone",
      categoryId: acId,
      scheduledDate: tomorrow(),
      timeSlot: "12_15",
      issueTags: ["Not cooling"],
    } as Parameters<typeof adminCreateBooking>[1]);
    expect(staff.id).toBeTruthy();

    await setSetting(admin, "maintenance_mode", false);
    await expect(book(c)).resolves.toMatchObject({ code: expect.any(String) });
  });
});

describe("partner_signups_enabled", () => {
  it("off: choosing technician is refused and nothing is set; customer still works", async () => {
    await setSetting(admin, "partner_signups_enabled", false);
    const wouldBeTech = await createTestUser(null);
    const wouldBeCustomer = await createTestUser(null);
    users.push(wouldBeTech.userId, wouldBeCustomer.userId);
    await rejects(setRole(wouldBeTech, "mechanic"), "PARTNER_SIGNUPS_PAUSED");
    expect((await db.select().from(profiles).where(eq(profiles.id, wouldBeTech.userId)))[0]!.role).toBeNull();
    expect(await db.select().from(mechanics).where(eq(mechanics.id, wouldBeTech.userId))).toEqual([]);
    await expect(setRole(wouldBeCustomer, "customer")).resolves.toMatchObject({ role: "customer" });

    await setSetting(admin, "partner_signups_enabled", true);
    await expect(setRole(wouldBeTech, "mechanic")).resolves.toMatchObject({ role: "mechanic" });
  });
});

describe("customer_signups_paused_cities", () => {
  it("a first booking in a paused city is refused (any letter case); someone who has booked before carries on", async () => {
    const regular = await customer(null);
    await book(regular, "09_12");
    const newcomer = await customer(null);

    await setSetting(admin, "customer_signups_paused_cities", ["begusarai"]);
    await rejects(book(newcomer), "NEW_CUSTOMERS_PAUSED");
    await expect(book(regular, "12_15")).resolves.toMatchObject({ code: expect.any(String) });

    await setSetting(admin, "customer_signups_paused_cities", ["Patna"]);
    await expect(book(newcomer)).resolves.toMatchObject({ code: expect.any(String) });
  });
});

describe("saving flags", () => {
  it("needs the keys' permission; saved with before / after in the audit log", async () => {
    const field = await createTestStaff("field_agent");
    users.push(field.userId);
    await rejects(saveSettings(field, { maintenance_mode: { from: false, to: true } }), "FORBIDDEN");

    await saveSettings(admin, { maintenance_mode: { from: false, to: true }, customer_signups_paused_cities: { from: [], to: ["Patna"] } });
    const audit = await db
      .select()
      .from(adminAuditLog)
      .where(and(eq(adminAuditLog.adminId, admin.userId), eq(adminAuditLog.action, "setting.update"), eq(adminAuditLog.targetId, "maintenance_mode")));
    expect(audit.at(-1)!.payload).toEqual({ before: false, after: true });
  });
});
