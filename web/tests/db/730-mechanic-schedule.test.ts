import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { bookingOffers, bookings, mechanicLocations, mechanics } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { weekdayOf } from "@/lib/mechanics/schedule";
import { createAddress } from "@/lib/data/addresses";
import { listAssignableMechanics } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getOwnWeeklyOff, getPartnerForAdmin } from "@/lib/data/mechanics";
import { createBooking } from "@/lib/services/bookings";
import { adminAssign } from "@/lib/services/admin-bookings";
import { adminOffer } from "@/lib/services/dispatch";
import { setWeeklySchedule } from "@/lib/services/mechanics";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { closeServiceArea, createTestMechanic, createTestUser, deleteTestUsers, openServiceArea } from "./helpers";

// P9-T03 (06 §3.1, FR-M-16): weekly working slots — saving them, dispatch skipping an off slot,
// staff Offer refusing it and staff Assign needing a reason, and the picker's flag.

const db = requireDb();
const users: string[] = [];
const fileMechanics: string[] = [];
const fileBookings: string[] = [];
const KM = 1 / 111.045;
// South of the usual Begusarai test pins (250-dispatch uses 25.3), so other files' mechanics stay out of range.
const BASE = { lat: 25.27, lng: 86.13 };
const tomorrow = () => addDays(todayIST(), 1);

let admin: Actor;
let areaId: string;
let acId: string;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function tech(km: number) {
  const m = await createTestMechanic("approved", [acId]);
  users.push(m.userId);
  fileMechanics.push(m.userId);
  await db.update(mechanics).set({ isOnline: true, onlineSince: new Date() }).where(eq(mechanics.id, m.userId));
  await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: BASE.lat + km * KM, lng: BASE.lng, updatedAt: new Date() });
  return m;
}

async function book(slot: "09_12" | "12_15") {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 4, Near Durga Mandir", area: "Barauni", city: "Begusarai", pincode: "851112", ...BASE });
  const { id } = await createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: tomorrow(), timeSlot: slot, issueTags: ["Not cooling"] });
  fileBookings.push(id);
  return id;
}

const openOffer = async (bookingId: string) => (await db.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, bookingId)))[0];

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  areaId = await openServiceArea(BASE);
  admin = await createTestUser("admin");
  users.push(admin.userId);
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
  await closeServiceArea(areaId);
  await deleteTestUsers(users);
  await closeDb();
});

describe("setWeeklySchedule", () => {
  it("saves, replaces and clears the off slots; staff see them on the partner page", async () => {
    const m = await createTestMechanic("approved");
    users.push(m.userId);
    expect(await getOwnWeeklyOff(m)).toEqual([]);

    expect((await setWeeklySchedule(m, { off: ["0:09_12", "0:12_15", "1:15_18", "0:09_12"] })).sort()).toEqual(["0:09_12", "0:12_15", "1:15_18"]);
    expect((await getOwnWeeklyOff(m)).sort()).toEqual(["0:09_12", "0:12_15", "1:15_18"]);
    expect((await getPartnerForAdmin(admin, m.userId)).weeklyOff.sort()).toEqual(["0:09_12", "0:12_15", "1:15_18"]);

    await setWeeklySchedule(m, { off: ["6:18_20"] });
    expect(await getOwnWeeklyOff(m)).toEqual(["6:18_20"]);
    await setWeeklySchedule(m, { off: [] });
    expect(await getOwnWeeklyOff(m)).toEqual([]);
  });

  it("refuses other roles, bad values, a week with nothing on, and an unapproved technician", async () => {
    const m = await createTestMechanic("approved");
    const pending = await createTestMechanic("pending_review");
    const c = await createTestUser("customer");
    users.push(m.userId, pending.userId, c.userId);

    await rejects(setWeeklySchedule(c, { off: [] }), "FORBIDDEN");
    await rejects(getOwnWeeklyOff(c), "FORBIDDEN");
    await rejects(setWeeklySchedule(m, { off: ["7:09_12"] }), "VALIDATION");
    await rejects(setWeeklySchedule(m, null), "VALIDATION");
    // Every enabled slot off (18_20 is off by default, so it doesn't count as "on").
    const everything = [0, 1, 2, 3, 4, 5, 6].flatMap((d) => ["09_12", "12_15", "15_18"].map((s) => `${d}:${s}`));
    await rejects(setWeeklySchedule(m, { off: everything }), "SCHEDULE_EMPTY");
    await rejects(setWeeklySchedule(pending, { off: [] }), "MECHANIC_NOT_APPROVED");
    expect(await getOwnWeeklyOff(m)).toEqual([]);
  });
});

describe("dispatch and staff", () => {
  it("an off slot is skipped by dispatch, refused by staff Offer, flagged in the picker and needs a reason to Assign", async () => {
    const day = weekdayOf(tomorrow());
    const near = await tech(1);
    const far = await tech(2);
    await setWeeklySchedule(near, { off: [`${day}:09_12`] });

    // The morning booking goes to the farther technician; the noon one to the nearer, as before.
    const morning = await book("09_12");
    expect((await openOffer(morning))?.mechanicId).toBe(far.userId);
    const noon = await book("12_15");
    expect((await openOffer(noon))?.mechanicId).toBe(near.userId);

    const picker = await listAssignableMechanics(admin, morning);
    expect(picker.find((m) => m.id === near.userId)).toMatchObject({ offSchedule: true, hasSkill: true, busy: false });
    expect(picker.find((m) => m.id === far.userId)).toMatchObject({ offSchedule: false });
    expect(picker.findIndex((m) => m.id === far.userId)).toBeLessThan(picker.findIndex((m) => m.id === near.userId));

    await rejects(adminOffer(admin, morning, near.userId), "MECHANIC_OFF_SCHEDULE");
    await rejects(adminAssign(admin, morning, { mechanicId: near.userId }), "MECHANIC_OFF_SCHEDULE");
    expect(await adminAssign(admin, morning, { mechanicId: near.userId, overrideReason: "Agreed on the phone to come early" })).toMatchObject({ status: "assigned", mechanicId: near.userId });
  });
});
