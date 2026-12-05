import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { bookings, mechanics } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getPartnerHome, listPartnerJobs } from "@/lib/data/bookings";
import { createBooking } from "@/lib/services/bookings";
import { setOnline } from "@/lib/services/mechanics";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import type { BookingStatus, MechanicStatus, TimeSlot } from "@/lib/db/schema/enums";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P3-T06: the Online/Offline switch (approved only to go online), partner home numbers and the
// next job, and the Today / Upcoming / Completed lists.

const db = requireDb();
const created: string[] = [];
let customers: Actor[];
let addressIds: string[];
let acId: string;
let admin: Actor;
let made = 0;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function mechanic(status: MechanicStatus = "approved") {
  const m = await createTestMechanic(status, [acId]);
  created.push(m.userId);
  return m;
}

/** A booking for `m`, created through the service, then moved to the given day/status directly. */
async function job(m: Actor, date: string, slot: TimeSlot, status: BookingStatus, extra: Partial<typeof bookings.$inferInsert> = {}) {
  const i = made++ % customers.length; // spreads bookings across customers (5 a day each)
  const b = await createBooking(customers[i]!, {
    categoryId: acId,
    addressId: addressIds[i]!,
    scheduledDate: addDays(todayIST(), 1),
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
  });
  await db
    .update(bookings)
    .set({ mechanicId: m.userId, scheduledDate: date, timeSlot: slot, status, ...extra })
    .where(eq(bookings.id, b.id));
  return b.id;
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  created.push(admin.userId);
  customers = [];
  addressIds = [];
  for (let i = 0; i < 3; i++) {
    const c = await createTestUser("customer");
    created.push(c.userId);
    customers.push(c);
    const address = await createAddress(c, { label: "Home", line1: "Ward 7", area: "Ulao", city: "Begusarai", pincode: "851134", lat: 25.4182, lng: 86.1272 });
    addressIds.push(address.id);
  }
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("setOnline", () => {
  it("an approved partner goes online and offline; it is saved", async () => {
    const m = await mechanic();
    const online = async () => (await db.select({ v: mechanics.isOnline }).from(mechanics).where(eq(mechanics.id, m.userId)))[0]!.v;
    expect(await setOnline(m, true)).toBe(true);
    expect(await online()).toBe(true);
    expect((await getPartnerHome(m)).isOnline).toBe(true);
    expect(await setOnline(m, false)).toBe(false);
    expect(await online()).toBe(false);
  });

  it("nobody else can go online; going offline is always allowed", async () => {
    for (const status of ["draft", "pending_review", "rejected", "suspended"] as const) {
      const m = await mechanic(status);
      await rejects(setOnline(m, true), "MECHANIC_NOT_APPROVED");
      expect(await setOnline(m, false)).toBe(false);
      expect((await db.select({ v: mechanics.isOnline }).from(mechanics).where(eq(mechanics.id, m.userId)))[0]!.v).toBe(false);
    }
    await rejects(setOnline(customers[0]!, true), "FORBIDDEN");
    await rejects(setOnline(admin, true), "FORBIDDEN");
    await rejects(setOnline(await mechanic(), "yes"), "VALIDATION");
  });
});

describe("partner home and My jobs", () => {
  it("splits today / upcoming / completed, counts them, and sums what was collected today", async () => {
    const today = todayIST();
    const yesterday = addDays(today, -1);
    const m = await mechanic();
    const other = await mechanic();

    const lateOpen = await job(m, yesterday, "15_18", "assigned"); // unfinished from yesterday → Today
    const doneYesterday = await job(m, yesterday, "09_12", "completed", { completedAt: new Date(Date.now() - 26 * 3600_000), totalDuePaise: 30000 });
    const doneToday = await job(m, today, "09_12", "completed", { completedAt: new Date(), totalDuePaise: 49900 });
    const cancelledToday = await job(m, today, "12_15", "cancelled");
    const laterToday = await job(m, today, "15_18", "assigned");
    const tomorrow = await job(m, addDays(today, 1), "09_12", "assigned");
    await job(other, today, "09_12", "assigned"); // someone else's

    const todayTab = await listPartnerJobs(m, "today");
    expect(todayTab.items.map((b) => b.id)).toEqual([lateOpen, doneToday, cancelledToday, laterToday]);
    expect(todayTab.counts).toEqual({ today: 4, upcoming: 1, completed: 2 });
    expect(todayTab.items[0]!.addressSnapshot.area).toBe("Ulao");
    expect((await listPartnerJobs(m, "upcoming")).items.map((b) => b.id)).toEqual([tomorrow]);
    expect((await listPartnerJobs(m, "completed")).items.map((b) => b.id)).toEqual([doneToday, doneYesterday]);

    const home = await getPartnerHome(m);
    expect(home.summary).toEqual({ jobsToday: 2, doneToday: 1, collectedTodayPaise: 49900 }); // cancelled not counted
    expect(home.nextJob?.id).toBe(lateOpen); // earliest open job

    // A job already in progress comes first, whatever its date.
    await db.update(bookings).set({ status: "on_the_way" }).where(eq(bookings.id, tomorrow));
    expect((await getPartnerHome(m)).nextJob?.id).toBe(tomorrow);
  });

  it("a partner with no jobs gets zeros and no next job", async () => {
    const m = await mechanic();
    const home = await getPartnerHome(m);
    expect(home).toMatchObject({ isOnline: false, summary: { jobsToday: 0, doneToday: 0, collectedTodayPaise: 0 }, nextJob: null });
    expect((await listPartnerJobs(m, "today")).counts).toEqual({ today: 0, upcoming: 0, completed: 0 });
  });

  it("is for mechanics only", async () => {
    await rejects(getPartnerHome(customers[0]!), "FORBIDDEN");
    await rejects(listPartnerJobs(admin, "today"), "FORBIDDEN");
  });
});
