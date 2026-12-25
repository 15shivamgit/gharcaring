import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { bookingOffers, bookings, mechanicLocations, mechanics } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getOpenOfferForMechanic } from "@/lib/data/offers";
import { cancelBooking, createBooking } from "@/lib/services/bookings";
import { advanceOwnOverdueOffers } from "@/lib/services/dispatch";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { closeServiceArea, createTestMechanic, createTestUser, deleteTestUsers, openServiceArea } from "./helpers";

// P4-T08 (03 §3a, §5): the partner app's offer poll — a mechanic sees only their own live offer,
// with no customer details, and an overdue one moves on to the next mechanic.

const db = requireDb();
const users: string[] = [];
const fileMechanics: string[] = [];
const fileBookings: string[] = [];
const KM = 1 / 111.045;
// Away from the other dispatch tests (250) and the usual Begusarai pin: > 10 km from both.
const BASE = { lat: 25.25, lng: 86.0 };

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

async function book(now = new Date()) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 4, Near Durga Mandir", area: "Barauni", city: "Begusarai", pincode: "851112", ...BASE });
  const { id } = await createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: addDays(todayIST(), 1), timeSlot: "09_12", issueTags: ["Not cooling"] }, { now });
  fileBookings.push(id);
  return { id, customer: c };
}

let area: string | undefined;

beforeAll(async () => {
  area = await openServiceArea(BASE); // P4-T05: booking at BASE needs an area there
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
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

describe("getOpenOfferForMechanic", () => {
  it("shows the offered mechanic just enough to decide — no name, phone or exact address", async () => {
    const a = await tech(1);
    const other = await tech(3);
    const t0 = new Date();
    const { id, customer } = await book(t0);
    const [booking] = await db.select().from(bookings).where(eq(bookings.id, id));

    const offer = await getOpenOfferForMechanic(a, { now: new Date(t0.getTime() + 10_000) });
    expect(offer).not.toBeNull();
    expect(Object.keys(offer!).sort()).toEqual(
      ["area", "bookingId", "category", "city", "distanceM", "id", "inspectionFeePaise", "plan", "remainingMs", "scheduledDate", "timeSlot", "today", "totalMs"].sort(),
    );
    expect(offer).toMatchObject({
      bookingId: id,
      plan: null,
      area: "Barauni",
      city: "Begusarai",
      scheduledDate: booking!.scheduledDate,
      timeSlot: "09_12",
      inspectionFeePaise: booking!.inspectionFeePaise,
      totalMs: 90_000,
      today: todayIST(),
      category: { slug: "ac-repair", nameEn: expect.any(String), nameHi: expect.any(String), icon: expect.any(String) },
    });
    expect(offer!.distanceM).toBeGreaterThan(950);
    expect(offer!.distanceM).toBeLessThan(1050);
    expect(offer!.remainingMs).toBeGreaterThan(79_000);
    expect(offer!.remainingMs).toBeLessThanOrEqual(80_000);
    expect(JSON.stringify(offer)).not.toMatch(/Durga|851112|\+91/);

    // Nobody else sees it; it isn't for customers.
    expect(await getOpenOfferForMechanic(other)).toBeNull();
    await rejects(getOpenOfferForMechanic(customer), "FORBIDDEN");

    // Cancelled → withdrawn → gone from the screen.
    await cancelBooking(customer, id);
    expect(await getOpenOfferForMechanic(a)).toBeNull();
  });
});

describe("advanceOwnOverdueOffers", () => {
  it("an offer that ran out disappears and the next mechanic is asked, on the first mechanic's own poll", async () => {
    const a = await tech(1);
    const b = await tech(2);
    const t0 = new Date();
    const { id, customer } = await book(t0);
    expect((await getOpenOfferForMechanic(a, { now: t0 }))?.bookingId).toBe(id);

    // Still live: nothing to do.
    expect(await advanceOwnOverdueOffers(a, { now: new Date(t0.getTime() + 60_000) })).toBe(0);

    // Run out: hidden at once, then the poll moves the booking on.
    const late = new Date(t0.getTime() + 91_000);
    expect(await getOpenOfferForMechanic(a, { now: late })).toBeNull();
    expect(await advanceOwnOverdueOffers(b, { now: late })).toBe(0); // not b's offer
    expect(await advanceOwnOverdueOffers(a, { now: late })).toBe(1);
    expect(await advanceOwnOverdueOffers(a, { now: late })).toBe(0); // safe to repeat
    expect((await db.select({ m: bookingOffers.mechanicId, s: bookingOffers.status }).from(bookingOffers).where(eq(bookingOffers.bookingId, id)).orderBy(bookingOffers.offeredAt)).map((r) => [r.m, r.s])).toEqual([
      [a.userId, "expired"],
      [b.userId, "offered"],
    ]);
    expect((await getOpenOfferForMechanic(b, { now: late }))?.bookingId).toBe(id);

    await rejects(advanceOwnOverdueOffers(customer), "FORBIDDEN");
  });
});
