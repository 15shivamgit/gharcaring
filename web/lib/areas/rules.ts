import { distanceKm } from "@/lib/utils/geo";

/*
 * Service areas (P4-T05, 03 `service_areas` / `isServiceable`): the pure rules, shared by the
 * booking service, booking step 2 and the admin area form.
 */

export type AreaCircle = { centerLat: number; centerLng: number; radiusKm: number };
export type Point = { lat: number; lng: number };

/** A point this close past the edge still counts as inside (1 m: rounding, not policy). */
export const EDGE_TOLERANCE_KM = 0.001;

/** What staff may set as an area's radius. */
export const AREA_RADIUS_MIN_KM = 0.5;
export const AREA_RADIUS_MAX_KM = 50;

/** Inside at least one of these circles (on the edge counts). */
export function inAnyArea(point: Point, areas: readonly AreaCircle[]): boolean {
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return false;
  return areas.some((a) => distanceKm(point, { lat: a.centerLat, lng: a.centerLng }) <= a.radiusKm + EDGE_TOLERANCE_KM);
}

/**
 * Whether an address can be booked: a pinned one by its pin, one without a pin by its city having
 * an active area (`liveCities`: the active areas' cities, any case).
 */
export function addressServed(
  address: { lat: number | null; lng: number | null; city: string },
  areas: readonly (AreaCircle & { city: string })[],
): boolean {
  if (address.lat !== null && address.lng !== null) return inAnyArea({ lat: address.lat, lng: address.lng }, areas);
  const city = address.city.trim().toLowerCase();
  return areas.some((a) => a.city.trim().toLowerCase() === city);
}

/**
 * The `area_interest` lead's message (03 "Notify me"): the PIN, and the pin rounded to 2 decimals
 * (about 1 km) — never the house line.
 */
export function interestNote(address: { pincode: string; lat: number | null; lng: number | null }): string {
  const parts = [`PIN ${address.pincode}`];
  if (address.lat !== null && address.lng !== null) parts.push(`near ${address.lat.toFixed(2)}, ${address.lng.toFixed(2)}`);
  return parts.join(" · ");
}
