import type { BookingStatus } from "@/lib/db/schema/enums";
import { distanceKm } from "@/lib/utils/geo";
import { nearestOnRoute, OFF_ROUTE_M, routeLengthM, type LatLng } from "./eta";

/*
 * The technician's in-app route (P5-T04, 07 §5): what `GET /api/bookings/[id]/route` answers, and
 * the pure maths the Route card shows — the distance left and the next turn. Client-safe.
 */

/** The answer's route: path as `[lat, lng]` pairs, turns as the provider's maneuver word and its start. */
export type RouteWire = { path: [number, number][]; steps: { m: string; lat: number; lng: number }[]; distanceM: number; durationS: number; fetchedAt: string };
export type JourneyRouteAnswer = { status: BookingStatus; route: RouteWire | null };

export type RouteStep = { maneuver: string; at: LatLng };
export type JourneyRoute = { path: LatLng[]; steps: RouteStep[] };

/** Our words for a turn (messages `partner.route.turns`). */
export type Turn = "left" | "right" | "slightLeft" | "slightRight" | "sharpLeft" | "sharpRight" | "uturn" | "roundabout" | "straight" | "arrive";

export type RouteProgress = {
  /** The gap to the route + the rest of it (metres). */
  remainingM: number;
  /** More than 500 m from the route: it no longer describes the trip (the server fetches a new one). */
  offRoute: boolean;
  /** The next turn ahead, or the destination; null while off the route. */
  next: { turn: Turn; inM: number } | null;
};

/** A turn this close behind the technician counts as taken. */
const PASSED_M = 10;

/** The wire route as points; null when there is nothing to draw (fewer than two points). */
export function routeFromWire(wire: RouteWire | null): JourneyRoute | null {
  if (!wire || wire.path.length < 2) return null;
  return { path: wire.path.map(([lat, lng]) => ({ lat, lng })), steps: wire.steps.map((s) => ({ maneuver: s.m, at: { lat: s.lat, lng: s.lng } })) };
}

/**
 * The provider's maneuver word (Ola: `turn-left`, `turn-slight-right`, `uturn`, `roundabout-left`,
 * `arrive`, …) as one of our turns. Anything unknown reads as "continue straight".
 */
export function turnOf(maneuver: string): Turn {
  const m = maneuver.toLowerCase();
  if (m.startsWith("arrive")) return "arrive";
  if (m.includes("roundabout") || m.includes("rotary")) return "roundabout";
  if (m.includes("uturn") || m.includes("u-turn")) return "uturn";
  const side = m.includes("left") ? "Left" : m.includes("right") ? "Right" : null;
  if (!side) return "straight";
  if (m.includes("sharp")) return `sharp${side}`;
  if (["slight", "keep", "fork", "ramp", "merge"].some((w) => m.includes(w))) return `slight${side}`;
  return side === "Left" ? "left" : "right";
}

/** Where the technician is along the route: distance left and the next turn ahead. */
export function routeProgress(route: JourneyRoute, me: LatLng): RouteProgress {
  const here = nearestOnRoute(route.path, me);
  const total = routeLengthM(route.path);
  const remainingM = here.offsetM + total - here.alongM;
  const offRoute = here.offsetM > OFF_ROUTE_M;
  if (offRoute) return { remainingM, offRoute, next: null };
  for (const step of route.steps) {
    if (step.maneuver === "depart") continue;
    const along = nearestOnRoute(route.path, step.at).alongM;
    if (along > here.alongM + PASSED_M) return { remainingM, offRoute, next: { turn: turnOf(step.maneuver), inM: along - here.alongM } };
  }
  return { remainingM, offRoute, next: { turn: "arrive", inM: Math.max(0, total - here.alongM) } };
}

/** As the crow flies, for when there is no route (metres). */
export const straightM = (a: LatLng, b: LatLng): number => distanceKm(a, b) * 1000;

/** `GET /api/bookings/[id]/route` from the browser: the answer, "gone" (401 / 404), or null (try again later). */
export async function fetchJourneyRoute(bookingId: string): Promise<JourneyRouteAnswer | "gone" | null> {
  try {
    const res = await fetch(`/api/bookings/${bookingId}/route`, { cache: "no-store", headers: { accept: "application/json" } });
    if (res.status === 401 || res.status === 404) return "gone";
    if (!res.ok) return null;
    return (await res.json()) as JourneyRouteAnswer;
  } catch {
    return null;
  }
}
