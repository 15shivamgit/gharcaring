import { round5 } from "./geo";
import type { LatLng, MapMode } from "./provider";

/*
 * Links the screens build from a pin (P4-T09, 05 §4): Google Maps directions for the technician and
 * our own static map image. Pure, so client and server components share them.
 */

/**
 * Turn-by-turn in the Google Maps app (05 §4 "Navigation"): free, no key. To the pin's coordinates,
 * never geocoded text, so a bad geocode can't send anyone wrong; the written address only for an
 * address saved without a pin. Two-wheeler, the way technicians travel.
 */
export function directionsUrl(to: LatLng | string): string {
  const destination = typeof to === "string" ? to : `${to.lat},${to.lng}`;
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination, travelmode: "two-wheeler" })}`;
}

/** The preview's size and zoom: street level, sharp enough at phone width, one cache entry per pin. */
export const STATIC_PREVIEW = { w: 400, h: 200, zoom: 16 } as const;

/** Our `/api/maps/static` image of a pin (the server key never reaches the browser). */
export function staticMapSrc(pin: LatLng, mode: MapMode): string {
  const { w, h, zoom } = STATIC_PREVIEW;
  const q = new URLSearchParams({ lat: String(round5(pin.lat)), lng: String(round5(pin.lng)), zoom: String(zoom), w: String(w), h: String(h), mode });
  return `/api/maps/static?${q}`;
}
