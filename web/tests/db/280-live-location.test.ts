import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingLiveLocation, bookingOtps, bookings, mechanicLocations, mechanics } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays, slotStart } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getJourneyLocation } from "@/lib/data/tracking";
import { cancelBooking } from "@/lib/services/bookings";
import { markArrived, startJourney, verifyStartOtp } from "@/lib/services/jobs";
import { purgeLiveLocations, shareJourneyLocation } from "@/lib/services/tracking";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P5-T01: the mechanic's live position for a booking (07-module-live-tracking §7) — who may send
// and read it, only while on the way / arrived, one point per 5 s, and the point gone the moment
// the trip ends (start code verified, or cancelled), with the daily purge as the safety net.

const db = requireDb();
const created: string[] = [];
const PIN = { lat: 25.4182, lng: 86.1272 };
const OTP = "4826";
const DAY = addDays(todayIST(), 1);
const T0 = new Date(slotStart(DAY, "09_12").getTime() - 60 * 60_000); // an hour before the slot
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
/** 5 m/s from the GPS = 18 km/h. */
const FIX = { lat: 25.41, lng: 86.12, heading: 90, speed: 5, accuracy: 12 };

let acId: string;
let m: Actor; // the assigned mechanic
let other: Actor; // another approved mechanic
let c: Actor; // the booking's customer
let stranger: Actor; // another customer
let admin: Actor;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** A booking already in `status`, assigned to `m`. */
async function bookingAt(status: BookingStatus) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    ...PIN,
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: OTP });
  return id;
}

const liveRow = async (id: string) => (await db.select().from(bookingLiveLocation).where(eq(bookingLiveLocation.bookingId, id)))[0];
const lastKnown = async (id: string) => (await db.select().from(mechanicLocations).where(eq(mechanicLocations.mechanicId, id)))[0];
/** `serverTime`: when the server answered (P5-T06: the customer's card measures ages on its clock). */
const SERVER_TIME = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/);
const nothingShown = (status: BookingStatus) => ({ status, position: null, updatedAt: null, serverTime: SERVER_TIME });

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  m = await createTestMechanic("approved", [acId]);
  other = await createTestMechanic("approved", [acId]);
  c = await createTestUser("customer");
  stranger = await createTestUser("customer");
  admin = await createTestUser("admin");
  created.push(m.userId, other.userId, c.userId, stranger.userId, admin.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("shareJourneyLocation / getJourneyLocation", () => {
  it("only the assigned mechanic shares, only on the way; the customer, the mechanic and staff read it — nobody else", async () => {
    const id = await bookingAt("assigned");
    // Before the journey: nothing saved, nothing shown.
    expect(await shareJourneyLocation(m, id, FIX, { now: T0 })).toEqual({ saved: false, status: "assigned" });
    expect(await getJourneyLocation(c, id)).toEqual(nothingShown("assigned"));
    expect(await liveRow(id)).toBeUndefined();

    await startJourney(m, id, { now: T0 });
    expect(await getJourneyLocation(c, id)).toEqual(nothingShown("on_the_way")); // no point yet
    expect(await shareJourneyLocation(m, id, FIX, { now: T0 })).toEqual({ saved: true, status: "on_the_way" });
    const seen = { status: "on_the_way", position: { lat: 25.41, lng: 86.12, heading: 90, speedKmh: 18, accuracyM: 12 }, updatedAt: T0.toISOString(), serverTime: SERVER_TIME };
    expect(await getJourneyLocation(c, id)).toEqual(seen);
    expect(await getJourneyLocation(m, id)).toEqual(seen);
    expect(await getJourneyLocation(admin, id)).toEqual(seen);

    // Anyone else: "not found", the same as a missing booking; and they can't send.
    await rejects(getJourneyLocation(stranger, id), "NOT_FOUND");
    await rejects(getJourneyLocation(other, id), "NOT_FOUND");
    await rejects(getJourneyLocation(c, uuidv7()), "NOT_FOUND");
    await rejects(shareJourneyLocation(c, id, FIX, { now: at(10) }), "FORBIDDEN");
    await rejects(shareJourneyLocation(admin, id, FIX, { now: at(10) }), "FORBIDDEN");
    await rejects(shareJourneyLocation(other, id, FIX, { now: at(10) }), "NOT_FOUND");
    await rejects(shareJourneyLocation(m, uuidv7(), FIX, { now: at(10) }), "NOT_FOUND");
    expect(await getJourneyLocation(c, id)).toEqual(seen); // unchanged
  });

  it("one point per 5 s; a bad body is refused; a poor fix isn't shown; a point refreshes the last-known location", async () => {
    const id = await bookingAt("on_the_way");
    await db.delete(mechanicLocations).where(eq(mechanicLocations.mechanicId, m.userId));
    await db.update(mechanics).set({ isOnline: true, onlineSince: T0 }).where(eq(mechanics.id, m.userId));
    try {
      expect(await shareJourneyLocation(m, id, FIX, { now: T0 })).toEqual({ saved: true, status: "on_the_way" });
      expect(await lastKnown(m.userId)).toMatchObject({ lat: 25.41, lng: 86.12, heading: 90, accuracyM: 12 });

      expect(await shareJourneyLocation(m, id, { ...FIX, lat: 25.42 }, { now: at(4) })).toEqual({ saved: false, status: "on_the_way" });
      expect(await liveRow(id)).toMatchObject({ lat: 25.41, updatedAt: T0 });
      expect(await shareJourneyLocation(m, id, { ...FIX, lat: 25.42 }, { now: at(5) })).toEqual({ saved: true, status: "on_the_way" });
      expect(await liveRow(id)).toMatchObject({ lat: 25.42, updatedAt: at(5) });
      // The last-known row keeps its own pace (30 s).
      expect((await lastKnown(m.userId))!.lat).toBe(25.41);

      // Worse than 100 m: not shown (the marker would jump).
      expect(await shareJourneyLocation(m, id, { ...FIX, lat: 25.43, accuracy: 150 }, { now: at(20) })).toEqual({ saved: false, status: "on_the_way" });
      expect((await liveRow(id))!.lat).toBe(25.42);

      for (const bad of [{ ...FIX, lat: 51 }, { ...FIX, heading: 360 }, { ...FIX, speed: -1 }, { ...FIX, speed: 120 }, { ...FIX, ts: 1 }, { lat: 25.4 }, null, "25.4,86.1"]) {
        await rejects(shareJourneyLocation(m, id, bad, { now: at(30) }), "VALIDATION");
      }

      // Only the position is required; the rest may be unknown.
      expect(await shareJourneyLocation(m, id, { lat: 25.44, lng: 86.12 }, { now: at(40) })).toEqual({ saved: true, status: "on_the_way" });
      expect(await getJourneyLocation(c, id)).toEqual({
        status: "on_the_way",
        position: { lat: 25.44, lng: 86.12, heading: null, speedKmh: null, accuracyM: null },
        updatedAt: at(40).toISOString(),
        serverTime: SERVER_TIME,
      });
      // The answer's time is the server's (a given clock in tests).
      expect((await getJourneyLocation(c, id, { now: at(55) })).serverTime).toBe(at(55).toISOString());
      expect((await lastKnown(m.userId))!.lat).toBe(25.44); // 40 s after the last one
    } finally {
      await db.update(mechanics).set({ isOnline: false, onlineSince: null }).where(eq(mechanics.id, m.userId));
    }
  });
});

describe("the point ends with the trip", () => {
  it("shared while arrived; gone once the start code is verified, and nobody can read or write it after", async () => {
    const id = await bookingAt("on_the_way");
    await shareJourneyLocation(m, id, FIX, { now: T0 });
    await markArrived(m, id, PIN, { now: at(60) });
    expect((await getJourneyLocation(c, id)).position).not.toBeNull();
    expect(await shareJourneyLocation(m, id, { ...FIX, lat: PIN.lat, lng: PIN.lng }, { now: at(90) })).toEqual({ saved: true, status: "arrived" });

    await verifyStartOtp(m, id, OTP, { now: at(120) });
    expect(await liveRow(id)).toBeUndefined();
    expect(await getJourneyLocation(c, id)).toEqual(nothingShown("inspecting"));
    expect(await getJourneyLocation(admin, id)).toEqual(nothingShown("inspecting"));
    expect(await shareJourneyLocation(m, id, FIX, { now: at(150) })).toEqual({ saved: false, status: "inspecting" });
    expect(await liveRow(id)).toBeUndefined();
  });

  it("gone when the booking is cancelled on the way (customer) or after arriving (staff)", async () => {
    const onTheWay = await bookingAt("on_the_way");
    await shareJourneyLocation(m, onTheWay, FIX, { now: T0 });
    await cancelBooking(c, onTheWay, "Changed my mind");
    expect(await liveRow(onTheWay)).toBeUndefined();
    expect(await shareJourneyLocation(m, onTheWay, FIX, { now: at(10) })).toEqual({ saved: false, status: "cancelled" });

    const arrived = await bookingAt("arrived");
    await shareJourneyLocation(m, arrived, FIX, { now: T0 });
    await cancelBooking(admin, arrived, "Customer not at home");
    expect(await liveRow(arrived)).toBeUndefined();
    expect(await getJourneyLocation(c, arrived)).toEqual(nothingShown("cancelled"));
  });

  it("a post racing the start code never leaves a point behind", async () => {
    for (let i = 0; i < 3; i++) {
      const id = await bookingAt("arrived");
      await Promise.all([verifyStartOtp(m, id, OTP, { now: at(200) }), shareJourneyLocation(m, id, FIX, { now: at(200) })]);
      expect((await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, id)))[0]!.status).toBe("inspecting");
      expect(await liveRow(id)).toBeUndefined();
    }
  });

  it("the daily purge deletes a point left behind by a finished trip and keeps live ones", async () => {
    const live = await bookingAt("on_the_way");
    await shareJourneyLocation(m, live, FIX, { now: T0 });
    const finished = await bookingAt("in_repair");
    await db.insert(bookingLiveLocation).values({ bookingId: finished, lat: FIX.lat, lng: FIX.lng, updatedAt: T0 }); // as if a bug left it

    expect((await purgeLiveLocations()).purged).toBeGreaterThanOrEqual(1);
    expect(await liveRow(finished)).toBeUndefined();
    expect(await liveRow(live)).toBeDefined();
    await purgeLiveLocations(); // safe to run again
    expect(await liveRow(live)).toBeDefined();
  });
});
