import type { LatLng } from "./eta";

/*
 * The customer map's bike marker (P5-T06, 07 §4): points arrive ~10 s apart, so the marker glides
 * from where it is to the new point over ~2 s instead of jumping, and its heading arrow turns the
 * shorter way round. Pure; MapView drives it with requestAnimationFrame.
 */

export const GLIDE_MS = 2_000;

/** Fast at first, settling gently at the end. `t` is clamped to 0…1. */
export function easeOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - (1 - x) ** 3;
}

/** Where the marker is `elapsedMs` into a glide from `from` to `to`. */
export function glideAt(from: LatLng, to: LatLng, elapsedMs: number, durationMs: number = GLIDE_MS): LatLng {
  const k = durationMs <= 0 ? 1 : easeOut(elapsedMs / durationMs);
  return { lat: from.lat + (to.lat - from.lat) * k, lng: from.lng + (to.lng - from.lng) * k };
}

/**
 * The arrow's next rotation (degrees, not wrapped) for a new compass `heading`, turning at most
 * 180° from `current` — so 350° → 10° turns 20° clockwise, not 340° back.
 */
export function turnTo(current: number, heading: number): number {
  const delta = ((((heading - current) % 360) + 540) % 360) - 180;
  return current + delta;
}
