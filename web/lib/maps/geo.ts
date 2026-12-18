import { distanceKm } from "@/lib/utils/geo";
import type { LatLng, Suggestion } from "./provider";

/*
 * Pure helpers of the maps layer (P4-T02, 05 §4): polyline decoding, coordinate rounding and the
 * city filter for search suggestions.
 */

/** Suggestions farther than this from the chosen city's centre are dropped (baseline, 05 §4). */
export const NEAR_CITY_KM = 15;
export const MAX_SUGGESTIONS = 5;

/** India's bounding box: points outside it are refused before any vendor call. */
export const INDIA_BOX = { minLat: 6, maxLat: 37, minLng: 68, maxLng: 98 } as const;

export function inIndia(p: LatLng): boolean {
  return p.lat >= INDIA_BOX.minLat && p.lat <= INDIA_BOX.maxLat && p.lng >= INDIA_BOX.minLng && p.lng <= INDIA_BOX.maxLng;
}

/** 5 decimals (~1 m): the cache key of a point, and all the precision a pin needs. */
export function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

/**
 * An encoded polyline (Google's format, which Ola uses) at `precision` decimals → points. A
 * truncated string stops at the last whole point instead of inventing one.
 */
export function decodePolyline(encoded: string, precision = 5): LatLng[] {
  const factor = 10 ** precision;
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = (): number | null => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= encoded.length) return null;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    const dLat = next();
    const dLng = next();
    if (dLat === null || dLng === null) break;
    lat += dLat;
    lng += dLng;
    points.push({ lat: lat / factor, lng: lng / factor });
  }
  return points;
}

export type NearSuggestion = Suggestion & { distanceM: number };

/** Suggestions within 15 km of the city centre, nearest first, at most 5, no repeated places. */
export function nearCity(suggestions: readonly Suggestion[], centre: LatLng): NearSuggestion[] {
  const seen = new Set<string>();
  return suggestions
    .map((s) => ({ ...s, distanceM: Math.round(distanceKm(centre, s) * 1000) }))
    .filter((s) => s.distanceM <= NEAR_CITY_KM * 1000 && !seen.has(s.id) && seen.add(s.id))
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, MAX_SUGGESTIONS);
}

/** The form a search is cached under: trimmed, spaces folded, lower case. */
export function normaliseQuery(query: string): string {
  return query.trim().replace(/\s+/g, " ").toLowerCase();
}
