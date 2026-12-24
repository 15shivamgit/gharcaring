import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { appSettings, bookings, mechanics } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { capacityKey } from "@/lib/bookings/capacity";
import { todayIST } from "@/lib/utils/dates";
import { weekdayOf } from "@/lib/mechanics/schedule";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { setSetting } from "@/lib/data/settings";
import { fullSlotsByCity } from "@/lib/data/slot-capacity";
import { createBooking, rescheduleBooking } from "@/lib/services/bookings";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import { setWeeklySchedule } from "@/lib/services/mechanics";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { closeServiceArea, createTestMechanic, createTestUser, deleteTestUsers, openServiceArea, randomPhone } from "./helpers";

// P9-T04 (06 §3.2): with slot_capacity_enabled on, a slot is Full for a service in a city when its
// free technicians are used up by waiting bookings; createBooking / rescheduleBooking refuse it,
// staff phone bookings don't; off = no limit.

const db = requireDb();
const users: string[] = [];
const fileBookings: string[] = [];
// Far from the other files' pins; a city name of its own so no other test's technicians count.
const PIN = { lat: 25.21, lng: 86.13 };
const CITY = `Capacitypur${Math.floor(Math.random() * 1e6)}`;
const day = () => addDays(todayIST(), 2);

let admin: Actor;
let acId: string;
let areaId: string;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function customer() {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 2, Near Kali Mandir", area: "Station Road", city: CITY, pincode: "851101", ...PIN });
  return { ...c, addressId: address.id };
}

async function book(slot: "09_12" | "12_15" | "15_18" = "09_12") {
  const c = await customer();
  const { id } = await createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: day(), timeSlot: slot, issueTags: ["Not cooling"] });
  fileBookings.push(id);
  return { id, customer: c };
}

async function tech() {
  const m = await createTestMechanic("approved", [acId]);
  users.push(m.userId);
  await db.update(mechanics).set({ baseCity: CITY }).where(eq(mechanics.id, m.userId));
  return m;
}

const capacity = (on: boolean) => setSetting(admin, "slot_capacity_enabled", on);

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  areaId = await openServiceArea(PIN);
  admin = await createTestUser("admin");
  users.push(admin.userId);
});

afterAll(async () => {
  await db.delete(appSettings).where(eq(appSettings.key, "slot_capacity_enabled"));
  if (fileBookings.length) await db.update(bookings).set({ status: "cancelled", dispatchRetryAt: null }).where(inArray(bookings.id, fileBookings));
  await closeServiceArea(areaId);
  await deleteTestUsers(users);
  await closeDb();
});

describe("slot capacity", () => {
  it("off: no limit, even in a city with no technicians", async () => {
    await capacity(false);
    const { customer: c } = await book();
    expect(await fullSlotsByCity(c, { cities: [CITY], categoryId: acId, dates: [day()], slots: ["09_12"] })).toEqual({});
  });

  it("on: a city with no technician for the service is Full; one technician takes one waiting booking per slot", async () => {
    await capacity(false);
    await db.update(bookings).set({ status: "cancelled" }).where(inArray(bookings.id, fileBookings));
    await capacity(true);
    const c = await customer();
    await rejects(createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: day(), timeSlot: "09_12", issueTags: ["Noise"] }), "SLOT_FULL");
    const all = await fullSlotsByCity(c, { cities: [CITY, CITY.toUpperCase()], categoryId: acId, dates: [day()], slots: ["09_12", "12_15"] });
    expect(all).toEqual({ [CITY.toLowerCase()]: [capacityKey(day(), "09_12"), capacityKey(day(), "12_15")] });

    const m = await tech();
    const first = await book("09_12");
    await rejects(book("09_12"), "SLOT_FULL");
    expect((await fullSlotsByCity(c, { cities: [CITY], categoryId: acId, dates: [day()], slots: ["09_12", "12_15"] }))[CITY.toLowerCase()]).toEqual([
      capacityKey(day(), "09_12"),
    ]);

    // Their off slot has no room either (P9-T03).
    await setWeeklySchedule(m, { off: [`${weekdayOf(day())}:15_18`] });
    await rejects(book("15_18"), "SLOT_FULL");

    // Reschedule: into the full slot no; the booking's own slot doesn't count against itself.
    const noon = await book("12_15");
    await rejects(rescheduleBooking(noon.customer, noon.id, { scheduledDate: day(), timeSlot: "09_12" }), "SLOT_FULL");
    await rejects(book("12_15"), "SLOT_FULL");
    await rescheduleBooking(first.customer, first.id, { scheduledDate: addDays(day(), 1), timeSlot: "09_12" });
    expect(await rescheduleBooking(noon.customer, noon.id, { scheduledDate: day(), timeSlot: "09_12" })).toMatchObject({ timeSlot: "09_12" });

    // Staff phone bookings aren't limited.
    const phone = randomPhone();
    const staffBooking = await adminCreateBooking(admin, {
      phone,
      fullName: "Ramesh Kumar",
      verbalConsent: true,
      newAddress: { label: "Home", line1: "Ward 3, Near Shiv Mandir", area: "Station Road", city: CITY, pincode: "851101", ...PIN },
      source: "phone",
      categoryId: acId,
      scheduledDate: day(),
      timeSlot: "09_12",
      issueTags: ["Not cooling"],
    } as Parameters<typeof adminCreateBooking>[1]);
    fileBookings.push(staffBooking.id);
    users.push(staffBooking.customerId);
  });

  it("only customers read the Full slots", async () => {
    await rejects(fullSlotsByCity(admin, { cities: [CITY], categoryId: acId, dates: [day()], slots: ["09_12"] }), "FORBIDDEN");
  });
});
