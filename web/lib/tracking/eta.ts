import { distanceKm } from "@/lib/utils/geo";

/*
 * The customer's "~12 min · 3.4 km" while the technician is on the way (07-module-live-tracking §4,
 * P5-T05). Pure maths on the latest live point, the home pin and the route from Directions (a list
 * of points; the maps layer decodes the provider's polyline, P4-T02), plus the rule for when to
 * ask Directions again. Distances in metres, times in ms.
 */

export type LatLng = { lat: number; lng: number };
/** A live point and when the server saved it (`updatedAt`, ms). */
export type Sample = LatLng & { at: number };

/** Town two-wheeler traffic, until there is enough movement to measure. */
export const DEFAULT_SPEED_KMH = 18;
export const MIN_SPEED_KMH = 10;
export const MAX_SPEED_KMH = 30;
/** Speed is averaged over this much recent movement… */
export const SPEED_WINDOW_MS = 5 * 60_000;
/** …and needs at least this much of it. */
export const MIN_SPEED_SPAN_MS = 60_000;
/** Further than this from the route, it no longer describes the trip. */
export const OFF_ROUTE_M = 500;
/** Roads aren't straight: the fallback stretches the straight line by this much. */
export const STRAIGHT_LINE_FACTOR = 1.4;
/** Within this of the home pin: "Technician is nearby". */
export const NEARBY_M = 100;
export const MAX_DIRECTIONS_CALLS = 6;
export const DIRECTIONS_REFRESH_MS = 5 * 60_000;
export const DIRECTIONS_MIN_GAP_MS = 60_000;

const metres = (a: LatLng, b: LatLng) => distanceKm(a, b) * 1000;
const M_PER_DEG = (Math.PI * 6_371_000) / 180; // the same Earth as distanceKm

/**
 * The point of the route nearest to `p`: how far `p` is from it (`offsetM`) and how far along the
 * route it lies (`alongM`). Segments are projected flat around `p` — fine at town scale.
 */
export function nearestOnRoute(route: readonly LatLng[], p: LatLng): { offsetM: number; alongM: number } {
  const cos = Math.cos((p.lat * Math.PI) / 180);
  const flat = (q: LatLng) => ({ x: (q.lng - p.lng) * cos * M_PER_DEG, y: (q.lat - p.lat) * M_PER_DEG });
  let best = { offsetM: metres(route[0]!, p), alongM: 0 };
  let walked = 0;
  for (let i = 1; i < route.length; i++) {
    const a = flat(route[i - 1]!);
    const b = flat(route[i]!);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    // Where along this segment `p` (the origin) falls, kept within its ends.
    const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / lengthSq));
    const offsetM = Math.hypot(a.x + t * dx, a.y + t * dy);
    const segmentM = metres(route[i - 1]!, route[i]!);
    if (offsetM < best.offsetM) best = { offsetM, alongM: walked + t * segmentM };
    walked += segmentM;
  }
  return best;
}

/** The route's length. */
export function routeLengthM(route: readonly LatLng[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i++) total += metres(route[i - 1]!, route[i]!);
  return total;
}

/**
 * Average speed over the last 5 min of live points (path length ÷ time), or null with less than
 * 1 min of them. Samples must be in time order.
 */
export function observedSpeedKmh(samples: readonly Sample[], now: number): number | null {
  const recent = samples.filter((s) => now - s.at <= SPEED_WINDOW_MS);
  if (recent.length < 2) return null;
  const spanMs = recent[recent.length - 1]!.at - recent[0]!.at;
  if (spanMs < MIN_SPEED_SPAN_MS) return null;
  let path = 0;
  for (let i = 1; i < recent.length; i++) path += metres(recent[i - 1]!, recent[i]!);
  return path / 1000 / (spanMs / 3_600_000);
}

/** The speed the ETA uses: observed, else 18 km/h; always within 10–30 km/h. */
export function etaSpeedKmh(observed: number | null): number {
  return Math.min(MAX_SPEED_KMH, Math.max(MIN_SPEED_KMH, observed ?? DEFAULT_SPEED_KMH));
}

export type Eta = {
  /** What's left to travel, in metres. */
  distanceM: number;
  /** Rounded up, at least 1. */
  minutes: number;
  /** "route": along the Directions route · "straight": straight line × 1.4 (no route, or off it). */
  basis: "route" | "straight";
  /** More than 500 m from the route: time to ask Directions again (`directionsDue`). */
  offRoute: boolean;
  /** Within 100 m of the home pin. */
  nearby: boolean;
};

/**
 * ETA from the latest point. With a route (two or more points) the technician is within 500 m of:
 * the gap to it + the rest of the route. Otherwise the straight line to the home × 1.4.
 */
export function estimateEta({ position, home, route, speedKmh }: { position: LatLng; home: LatLng; route: readonly LatLng[] | null; speedKmh: number }): Eta {
  const straightM = metres(position, home);
  const nearest = route && route.length >= 2 ? nearestOnRoute(route, position) : null;
  const offRoute = nearest !== null && nearest.offsetM > OFF_ROUTE_M;
  const onRoute = nearest !== null && !offRoute;
  const distanceM = onRoute ? nearest.offsetM + routeLengthM(route!) - nearest.alongM : straightM * STRAIGHT_LINE_FACTOR;
  const minutes = Math.max(1, Math.ceil(distanceM / ((speedKmh * 1000) / 60)));
  return { distanceM, minutes, basis: onRoute ? "route" : "straight", offRoute, nearby: straightM <= NEARBY_M };
}

/**
 * Whether to ask Directions now: the first time; then if the technician is off the route, or the
 * route is 5 min old (or the last call failed, 5 min ago) — never two calls within 1 min, never
 * more than 6 per booking (free tier, 07 §6).
 */
export function directionsDue({ calls, lastCallAt }: { calls: number; lastCallAt: number | null }, { now, offRoute }: { now: number; offRoute: boolean }): boolean {
  if (calls >= MAX_DIRECTIONS_CALLS) return false;
  if (lastCallAt === null) return true;
  const since = now - lastCallAt;
  if (since < DIRECTIONS_MIN_GAP_MS) return false;
  return offRoute || since >= DIRECTIONS_REFRESH_MS;
}
