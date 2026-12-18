import { cacheLife } from "next/cache";
import { CITIES } from "@/lib/catalog/cities";
import { nearCity, normaliseQuery, round5, type NearSuggestion } from "./geo";
import { getMapsProvider } from "./index";
import type { MapsResult, PlaceArea } from "./provider";

/*
 * Server caches in front of the maps vendor (P4-T02, 05 §4): searches per (city, normalised query)
 * for a day, reverse geocodes per point rounded to 5 decimals for 30 days (profiles `mapsSearch`,
 * `mapsPlaces` in next.config.ts). A failed answer is kept for a minute only. null = maps are off.
 */

export type CityKey = (typeof CITIES)[number]["key"];

/** Suggestions near the city (≤ 15 km, nearest first, ≤ 5). */
export async function searchPlaces(city: CityKey, query: string): Promise<MapsResult<NearSuggestion[]> | null> {
  "use cache";
  const provider = getMapsProvider();
  const centre = CITIES.find((c) => c.key === city)!.centre;
  if (!provider) {
    cacheLife("seconds");
    return null;
  }
  const result = await provider.autocomplete(normaliseQuery(query), centre);
  if (!result.ok) {
    cacheLife("seconds");
    return result;
  }
  cacheLife("mapsSearch");
  return { ok: true, value: nearCity(result.value, centre) };
}

/** The area, locality, district and PIN at a point (rounded to ~1 m). */
export async function placeAt(lat: number, lng: number): Promise<MapsResult<PlaceArea | null> | null> {
  "use cache";
  const provider = getMapsProvider();
  if (!provider) {
    cacheLife("seconds");
    return null;
  }
  const result = await provider.reverseGeocode({ lat: round5(lat), lng: round5(lng) });
  if (result.ok) cacheLife("mapsPlaces");
  else cacheLife("seconds");
  return result;
}
