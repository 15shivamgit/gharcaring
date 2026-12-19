import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingLiveLocation, bookingRoutes, bookings, type RouteStepRow } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { getMapsProvider } from "@/lib/maps";
import { round5 } from "@/lib/maps/geo";
import type { MapsProvider } from "@/lib/maps/provider";
import { directionsDue, nearestOnRoute, OFF_ROUTE_M } from "@/lib/tracking/eta";
import { countIntegrationError } from "@/lib/system/counters";
import type { JourneyRouteAnswer, RouteWire } from "@/lib/tracking/route";

/*
 * The trip's route (P5-T04, 07 §4–§5, 03 `booking_routes`): from the technician's last live point
 * to the home pin. The server alone decides when to ask Directions (≤ 6 calls per booking, never
 * two within a minute), so no browser can spend the free tier. A call is claimed with a
 * conditional UPDATE before the HTTP request: two readers at once never both call, and no row lock
 * is held while waiting for the provider.
 */

/** Plenty for a town trip; a longer answer is cut rather than stored whole. */
const MAX_PATH_POINTS = 5000;
const MAX_STEPS = 300;

type Options = { now?: Date; provider?: MapsProvider | null };

export async function getJourneyRoute(actor: Actor, bookingId: string, { now = new Date(), provider = getMapsProvider() }: Options = {}): Promise<JourneyRouteAnswer> {
  const db = requireDb();
  const [row] = await db
    .select({
      status: bookings.status,
      customerId: bookings.customerId,
      mechanicId: bookings.mechanicId,
      city: bookings.city,
      homeLat: bookings.lat,
      homeLng: bookings.lng,
      liveLat: bookingLiveLocation.lat,
      liveLng: bookingLiveLocation.lng,
      path: bookingRoutes.path,
      steps: bookingRoutes.steps,
      distanceM: bookingRoutes.distanceM,
      durationS: bookingRoutes.durationS,
      fetchedAt: bookingRoutes.fetchedAt,
      calls: bookingRoutes.calls,
      lastCallAt: bookingRoutes.lastCallAt,
    })
    .from(bookings)
    .leftJoin(bookingLiveLocation, eq(bookingLiveLocation.bookingId, bookings.id))
    .leftJoin(bookingRoutes, eq(bookingRoutes.bookingId, bookings.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  // The same people as the live point (getJourneyLocation); anyone else can't tell the id exists.
  const allowed = row && (row.customerId === actor.userId || row.mechanicId === actor.userId || hasPermission(actor, "booking.view", row.city));
  if (!row || !allowed) throw new AppError("NOT_FOUND");
  if (row.status !== "on_the_way") return { status: row.status, route: null };

  const cached: RouteWire | null =
    row.path && row.path.length >= 2 && row.fetchedAt
      ? { path: row.path, steps: row.steps ?? [], distanceM: row.distanceM ?? 0, durationS: row.durationS ?? 0, fetchedAt: row.fetchedAt.toISOString() }
      : null;
  const answer = (route: RouteWire | null): JourneyRouteAnswer => ({ status: row.status, route });
  if (row.homeLat === null || row.homeLng === null || row.liveLat === null || row.liveLng === null) return answer(cached);

  const live = { lat: row.liveLat, lng: row.liveLng };
  const offRoute = cached ? nearestOnRoute(cached.path.map(([lat, lng]) => ({ lat, lng })), live).offsetM > OFF_ROUTE_M : false;
  const calls = row.calls ?? 0;
  if (!provider || !directionsDue({ calls, lastCallAt: row.lastCallAt?.getTime() ?? null }, { now: now.getTime(), offRoute })) return answer(cached);

  // Claim the call: only the reader whose UPDATE still sees the count it read goes on.
  await db.insert(bookingRoutes).ignore().values({ bookingId });
  const [claim] = await db
    .update(bookingRoutes)
    .set({ calls: sql`${bookingRoutes.calls} + 1`, lastCallAt: now })
    .where(and(eq(bookingRoutes.bookingId, bookingId), eq(bookingRoutes.calls, calls)));
  if (claim.affectedRows !== 1) return answer(cached);

  const result = await provider.directions(live, { lat: row.homeLat, lng: row.homeLng });
  // Failed or no road: the call still counts (07 §4); the last route stays.
  if (!result.ok) void countIntegrationError("maps", now); // Integrations health (AC-T16)
  if (!result.ok || !result.value) return answer(cached);
  const route: RouteWire = {
    path: result.value.path.slice(0, MAX_PATH_POINTS).map((p) => [round5(p.lat), round5(p.lng)]),
    steps: result.value.steps.slice(0, MAX_STEPS).map((s): RouteStepRow => ({ m: s.maneuver.slice(0, 40), lat: round5(s.at.lat), lng: round5(s.at.lng) })),
    distanceM: result.value.distanceM,
    durationS: result.value.durationS,
    fetchedAt: now.toISOString(),
  };
  await db
    .update(bookingRoutes)
    .set({ path: route.path, steps: route.steps, distanceM: route.distanceM, durationS: route.durationS, fetchedAt: now })
    .where(eq(bookingRoutes.bookingId, bookingId));
  return answer(route);
}
