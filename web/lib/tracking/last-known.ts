import { INDIA_BOUNDS } from "@/lib/geo/india";

/*
 * Last-known location rules (07-module-live-tracking §3, P4-T06), shared by the partner app's
 * sender (components/partner/location-beacon.tsx) and the server (lib/services/locations.ts).
 * Pure functions, unit-tested.
 */

/** The partner app sends one fix a minute while online, open and visible. */
export const LAST_KNOWN_INTERVAL_MS = 60_000;
/** The server ignores a fix if the saved one is younger than this. */
export const LAST_KNOWN_MIN_GAP_MS = 30_000;
/** Low-accuracy (Wi-Fi/cell) fixes are fine for dispatch, which works in km; worse than this is dropped. */
export const LAST_KNOWN_MAX_ACCURACY_M = 1000;

export type LastKnownFix = { lat: number; lng: number; heading: number | null; accuracy: number | null };

type Coords = { latitude: number; longitude: number; heading: number | null; accuracy: number | null };

const inIndia = (lat: number, lng: number) =>
  lat >= INDIA_BOUNDS.lat.min && lat <= INDIA_BOUNDS.lat.max && lng >= INDIA_BOUNDS.lng.min && lng <= INDIA_BOUNDS.lng.max;

/**
 * A browser fix → the payload for `POST /api/partner/location`, or null when it isn't worth
 * sending (no position, outside India, accuracy worse than 1 km). Coordinates are rounded to
 * 5 decimals (≈ 1 m); heading (NaN or null when standing still) to whole degrees 0–359.
 */
export function toLastKnownFix(c: Coords): LastKnownFix | null {
  const { latitude: lat, longitude: lng } = c;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inIndia(lat, lng)) return null;
  const accuracy = c.accuracy !== null && Number.isFinite(c.accuracy) ? Math.round(c.accuracy) : null;
  if (accuracy !== null && accuracy > LAST_KNOWN_MAX_ACCURACY_M) return null;
  const heading = c.heading !== null && Number.isFinite(c.heading) ? ((Math.round(c.heading) % 360) + 360) % 360 : null;
  return { lat: round5(lat), lng: round5(lng), heading, accuracy };
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Whether the sender should take a new fix: never sent yet, or a minute since the last try. */
export function isDue(lastTryAt: number | null, now: number, intervalMs = LAST_KNOWN_INTERVAL_MS): boolean {
  return lastTryAt === null || now - lastTryAt >= intervalMs;
}
