/*
 * The maps vendor interface (P4-T02, 05-external-services §4 "Maps provider layer"). Screens and
 * routes use these types only; `lib/maps/index.ts` picks the implementation (Ola today). Calls never
 * throw: they answer a result with an error code, and never carry the key or what a customer typed.
 */

export type LatLng = { lat: number; lng: number };
export type MapMode = "light" | "dark";

/** One search suggestion: a place with its point (no second "details" call needed). */
export type Suggestion = { id: string; title: string; subtitle: string; lat: number; lng: number };

/** What reverse geocoding suggests for a pin; any part may be empty. */
export type PlaceArea = { area: string; locality: string; district: string; pincode: string };

/** A turn along a route: the provider's maneuver word (`turn-left`, `arrive`, …) and where the step starts. */
export type RouteStep = { maneuver: string; at: LatLng };

/** A route: length, time, the path to draw (decoded points) and its turns (may be empty). */
export type Route = { distanceM: number; durationS: number; path: LatLng[]; steps: RouteStep[] };

export type StaticMapRequest = { center: LatLng; zoom: number; width: number; height: number; mode: MapMode };
export type StaticMapImage = { bytes: Uint8Array<ArrayBuffer>; contentType: string };

export type MapsError = "timeout" | "network" | "bad_answer" | `http_${number}`;
export type MapsResult<T> = { ok: true; value: T } | { ok: false; error: MapsError };

export interface MapsProvider {
  /** Places matching what was typed, biased to `near`. */
  autocomplete(query: string, near: LatLng): Promise<MapsResult<Suggestion[]>>;
  /** The area, locality, district and PIN at a point; null = nothing known there. */
  reverseGeocode(point: LatLng): Promise<MapsResult<PlaceArea | null>>;
  /** A two-wheeler road route; null = no route between the points. Server-only (07 §4, ≤ 6 per booking). */
  directions(from: LatLng, to: LatLng): Promise<MapsResult<Route | null>>;
  /** A small map image with a pin at the centre. */
  staticMap(request: StaticMapRequest): Promise<MapsResult<StaticMapImage>>;
  /** The vector style for MapLibre, without a key (the browser adds the public one). */
  styleUrl(mode: MapMode): string;
}
