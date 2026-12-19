import { CITIES } from "@/lib/catalog/cities";
import type { LatLng } from "./provider";

/*
 * Rules of the location picker (P4-T03, 05 §4 "UX mitigations" and the ADR-006 measurements).
 * Pure, so they are tested without a map.
 */

/** Autocomplete starts at 3 characters, 300 ms after the last key (mitigation 4); the route takes ≤ 80. */
export const SEARCH_DEBOUNCE_MS = 300;
export const MIN_QUERY = 3;
export const MAX_QUERY = 80;
/** Reverse geocode once the map has rested this long (the route allows 30 a minute). */
export const REVERSE_DEBOUNCE_MS = 700;
/** Street level for a pin; town level before there is one. */
export const PIN_ZOOM = 17;
export const CITY_ZOOM = 13;
/** A GPS fix worse than this asks the customer to check the pin. */
export const LOW_ACCURACY_M = 100;

export type PinMethod = "search" | "drag" | "gps";
export type PinOutcome = "found" | "not_found" | "no_search";

/** The text to search for, or null while it is too short. */
export function searchable(query: string): string | null {
  const q = query.trim();
  return q.length >= MIN_QUERY ? q.slice(0, MAX_QUERY) : null;
}

/** Hindi script: Ola finds it in Patna, not in Begusarai, so a miss suggests English letters (mitigation 9). */
export function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

/**
 * `address_pin_set.outcome` (05 §4): `found` = a suggestion was picked; `not_found` = they searched
 * but picked nothing; `no_search` = they never searched.
 */
export function pinOutcome({ searched, picked }: { searched: boolean; picked: boolean }): PinOutcome {
  return picked ? "found" : searched ? "not_found" : "no_search";
}

/** 6 decimals (~10 cm), the precision of `addresses.lat` / `lng` (DECIMAL(9,6)). */
export function pinValue(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

/** Where the map opens: the saved pin at street level, else the chosen city's centre (Begusarai for others). */
export function startView(cityKey: string | null, pin: LatLng | null): { centre: LatLng; zoom: number } {
  if (pin) return { centre: pin, zoom: PIN_ZOOM };
  const city = CITIES.find((c) => c.key === cityKey) ?? CITIES[0];
  return { centre: city.centre, zoom: CITY_ZOOM };
}

/** Autocomplete needs one of our cities; "Other" has no search (GPS and the map still work). */
export function searchCity(cityKey: string | null): string | null {
  return CITIES.some((c) => c.key === cityKey) ? cityKey : null;
}
