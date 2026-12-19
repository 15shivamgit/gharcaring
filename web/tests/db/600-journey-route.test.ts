import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingLiveLocation, bookingOtps, bookingRoutes, bookings } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays, slotStart } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getJourneyRoute } from "@/lib/services/routes";
import { cancelBooking } from "@/lib/services/bookings";
import { markArrived, verifyStartOtp } from "@/lib/services/jobs";
import { purgeLiveLocations } from "@/lib/services/tracking";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import type { LatLng, MapsProvider, MapsResult, Route } from "@/lib/maps/provider";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P5-T04: the trip's route (07 §4–§5, 03 `booking_routes`). The server alone decides when to ask
// Directions — the first time, then off route or every 5 min, never twice within a minute, at most
// 6 per booking, a failed call counted — and the row goes with the live point when the trip ends.

const db = requireDb();
const created: string[] = [];
const HOME = { lat: 25.4182, lng: 86.1272 };
const START = { lat: 25.41, lng: 86.12 };
/** ~2.5 km off the straight road from START to HOME. */
const FAR = { lat: 25.43, lng: 86.1 };
const OTP = "4826";
const DAY = addDays(todayIST(), 1);
const T0 = new Date(slotStart(DAY, "09_12").getTime() - 60 * 60_000);
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

let acId: string;
let m: Actor;
let other: Actor;
let c: Actor;
let stranger: Actor;
let admin: Actor;

/** A fake provider: counts the calls, answers a straight two-point route (or what `next` says). */
function fakeProvider(next: () => MapsResult<Route | null> | null = () => null) {
  const calls: { from: LatLng; to: LatLng }[] = [];
  const provider = {
    async directions(from: LatLng, to: LatLng) {
      calls.push({ from, to });
      await new Promise((r) => setTimeout(r, 20)); // a slow provider: concurrent readers overlap
      return (
        next() ?? {
          ok: true as const,
          value: { distanceM: 1200, durationS: 240, path: [from, { lat: 25.414123456, lng: 86.123456789 }, to], steps: [{ maneuver: "turn-right", at: { lat: 25.414123456, lng: 86.123456789 } }] },
        }
      );
    },
  } as unknown as MapsProvider;
  return { provider, calls };
}

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function bookingAt(status: BookingStatus, live: LatLng | null = START) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    ...HOME,
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: OTP });
  if (live) await db.insert(bookingLiveLocation).values({ bookingId: id, ...live, updatedAt: T0 });
  return id;
}

const moveTo = (id: string, p: LatLng) => db.update(bookingLiveLocation).set(p).where(eq(bookingLiveLocation.bookingId, id));
const routeRow = async (id: string) => (await db.select().from(bookingRoutes).where(eq(bookingRoutes.bookingId, id)))[0];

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

describe("getJourneyRoute", () => {
  it("asks Directions once from the live point, stores the route, and answers the same people as the live point", async () => {
    const id = await bookingAt("on_the_way");
    const { provider, calls } = fakeProvider();

    const first = await getJourneyRoute(m, id, { now: T0, provider });
    expect(calls).toEqual([{ from: START, to: HOME }]);
    expect(first).toEqual({
      status: "on_the_way",
      route: {
        path: [
          [25.41, 86.12],
          [25.41412, 86.12346],
          [25.4182, 86.1272],
        ],
        steps: [{ m: "turn-right", lat: 25.41412, lng: 86.12346 }],
        distanceM: 1200,
        durationS: 240,
        fetchedAt: T0.toISOString(),
      },
    });
    expect(await routeRow(id)).toMatchObject({ calls: 1, lastCallAt: T0, fetchedAt: T0, distanceM: 1200 });

    // The customer and staff see the stored route; nobody calls again within the 5 minutes.
    expect(await getJourneyRoute(c, id, { now: at(30), provider })).toEqual(first);
    expect(await getJourneyRoute(admin, id, { now: at(120), provider })).toEqual(first);
    expect(calls).toHaveLength(1);

    // Anyone else: "not found", the same as a missing booking.
    await rejects(getJourneyRoute(stranger, id, { now: at(30), provider }), "NOT_FOUND");
    await rejects(getJourneyRoute(other, id, { now: at(30), provider }), "NOT_FOUND");
    await rejects(getJourneyRoute(c, uuidv7(), { now: at(30), provider }), "NOT_FOUND");
    expect(calls).toHaveLength(1);
  });

  it("no route before or after the journey, without a live point, or without a provider", async () => {
    const { provider, calls } = fakeProvider();
    const assigned = await bookingAt("assigned");
    expect(await getJourneyRoute(m, assigned, { now: T0, provider })).toEqual({ status: "assigned", route: null });

    const noPoint = await bookingAt("on_the_way", null);
    expect(await getJourneyRoute(m, noPoint, { now: T0, provider })).toEqual({ status: "on_the_way", route: null });
    expect(await routeRow(noPoint)).toBeUndefined();

    const noKey = await bookingAt("on_the_way");
    expect(await getJourneyRoute(m, noKey, { now: T0, provider: null })).toEqual({ status: "on_the_way", route: null });
    expect(await routeRow(noKey)).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it("calls again when off route after a minute or when the route is 5 min old — at most 6 calls", async () => {
    const id = await bookingAt("on_the_way");
    const { provider, calls } = fakeProvider();
    await getJourneyRoute(m, id, { now: T0, provider });

    // Off the route, but within a minute of the last call: the old route.
    await moveTo(id, FAR);
    expect((await getJourneyRoute(m, id, { now: at(59), provider })).route?.fetchedAt).toBe(T0.toISOString());
    expect(calls).toHaveLength(1);

    // A minute on: a new route from where the technician is now.
    const second = await getJourneyRoute(m, id, { now: at(60), provider });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({ from: FAR, to: HOME });
    expect(second.route?.fetchedAt).toBe(at(60).toISOString());
    expect(second.route?.path[0]).toEqual([FAR.lat, FAR.lng]);

    // On the new route: nothing until it is 5 min old.
    expect((await getJourneyRoute(m, id, { now: at(60 + 299), provider })).route?.fetchedAt).toBe(at(60).toISOString());
    expect(calls).toHaveLength(2);
    await getJourneyRoute(m, id, { now: at(60 + 300), provider });
    expect(calls).toHaveLength(3);

    // Up to six calls in all; after that the last route stays.
    for (let i = 4; i <= 8; i++) await getJourneyRoute(m, id, { now: at(60 + 300 * (i - 2)), provider });
    expect(calls).toHaveLength(6);
    expect(await routeRow(id)).toMatchObject({ calls: 6 });
    expect((await getJourneyRoute(m, id, { now: at(9000), provider })).route?.fetchedAt).toBe(at(60 + 300 * 4).toISOString());
  });

  it("a failed call or no road counts but keeps the last route", async () => {
    const id = await bookingAt("on_the_way");
    let answer: MapsResult<Route | null> | null = { ok: false, error: "timeout" };
    const { provider, calls } = fakeProvider(() => answer);

    expect(await getJourneyRoute(m, id, { now: T0, provider })).toEqual({ status: "on_the_way", route: null });
    expect(await routeRow(id)).toMatchObject({ calls: 1, lastCallAt: T0, path: null });
    // Within the minute: no retry.
    await getJourneyRoute(m, id, { now: at(30), provider });
    expect(calls).toHaveLength(1);

    answer = null; // the provider works again — but only 5 min after the failed call
    await getJourneyRoute(m, id, { now: at(299), provider });
    expect(calls).toHaveLength(1);
    const ok = await getJourneyRoute(m, id, { now: at(300), provider });
    expect(ok.route?.fetchedAt).toBe(at(300).toISOString());

    answer = { ok: true, value: null }; // no road between the points
    expect((await getJourneyRoute(m, id, { now: at(600), provider })).route).toEqual(ok.route);
    expect(await routeRow(id)).toMatchObject({ calls: 3, fetchedAt: at(300) });
  });

  it("several readers at once: only one of them calls", async () => {
    const id = await bookingAt("on_the_way");
    const { provider, calls } = fakeProvider();
    const answers = await Promise.all([m, c, admin, m].map((actor) => getJourneyRoute(actor, id, { now: T0, provider })));
    expect(calls).toHaveLength(1);
    expect(await routeRow(id)).toMatchObject({ calls: 1 });
    expect(answers.every((a) => a.status === "on_the_way")).toBe(true);
  });
});

describe("the route ends with the trip", () => {
  it("gone once the start code is verified, or when the booking is cancelled", async () => {
    const { provider } = fakeProvider();
    const started = await bookingAt("on_the_way");
    await getJourneyRoute(m, started, { now: T0, provider });
    await markArrived(m, started, HOME, { now: at(60) });
    expect(await getJourneyRoute(c, started, { now: at(90), provider })).toEqual({ status: "arrived", route: null });
    expect(await routeRow(started)).toBeDefined();
    await verifyStartOtp(m, started, OTP, { now: at(120) });
    expect(await routeRow(started)).toBeUndefined();

    const cancelled = await bookingAt("on_the_way");
    await getJourneyRoute(m, cancelled, { now: T0, provider });
    await cancelBooking(c, cancelled, "Changed my mind");
    expect(await routeRow(cancelled)).toBeUndefined();
  });

  it("the daily purge deletes a route left behind by a finished trip and keeps live ones", async () => {
    const { provider } = fakeProvider();
    const live = await bookingAt("on_the_way");
    await getJourneyRoute(m, live, { now: T0, provider });
    const finished = await bookingAt("in_repair", null);
    await db.insert(bookingRoutes).values({ bookingId: finished, calls: 1, lastCallAt: T0 }); // as if a bug left it

    await purgeLiveLocations();
    expect(await routeRow(finished)).toBeUndefined();
    expect(await routeRow(live)).toBeDefined();
  });
});
