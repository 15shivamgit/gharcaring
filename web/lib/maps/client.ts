import type { LatLng, PlaceArea } from "./provider";

/*
 * The browser side of `/api/maps/*` (P4-T03): the picker's search and "what's here". Never throws;
 * an aborted search answers `aborted` so a newer one can win quietly.
 */

export type PlaceSuggestion = { id: string; title: string; subtitle: string; lat: number; lng: number; distanceM: number };
export type SearchAnswer = { ok: true; suggestions: PlaceSuggestion[] } | { ok: false; error: "unavailable" | "aborted" };

export async function searchPlaces(city: string, q: string, { signal, fetchImpl = fetch }: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}): Promise<SearchAnswer> {
  try {
    const res = await fetchImpl(`/api/maps/autocomplete?${new URLSearchParams({ city, q })}`, { signal });
    if (!res.ok) return { ok: false, error: "unavailable" };
    const body = (await res.json()) as { suggestions?: unknown };
    return { ok: true, suggestions: Array.isArray(body.suggestions) ? (body.suggestions as PlaceSuggestion[]) : [] };
  } catch {
    return { ok: false, error: signal?.aborted ? "aborted" : "unavailable" };
  }
}

/** The area / PIN at a point, or null (nothing there, maps off, offline). */
export async function placeAt(pin: LatLng, { signal, fetchImpl = fetch }: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}): Promise<PlaceArea | null> {
  try {
    const res = await fetchImpl(`/api/maps/reverse?${new URLSearchParams({ lat: String(pin.lat), lng: String(pin.lng) })}`, { signal });
    if (!res.ok) return null;
    const body = (await res.json()) as { place?: PlaceArea | null };
    return body.place ?? null;
  } catch {
    return null;
  }
}
