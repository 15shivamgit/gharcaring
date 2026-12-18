import { z } from "zod";
import { CITIES } from "@/lib/catalog/cities";
import { inIndia, round5 } from "./geo";
import type { MapMode } from "./provider";

/*
 * What the /api/maps/* routes accept (P4-T02, 05 §4 "Maps provider layer"), read from the query
 * string. Points are rounded to 5 decimals here, so equal pins share one cache entry.
 */

export const QUERY_MIN = 3;
export const QUERY_MAX = 80;

const cityKeys = CITIES.map((c) => c.key) as [(typeof CITIES)[number]["key"], ...(typeof CITIES)[number]["key"][]];
const coordinate = z.coerce.number().refine(Number.isFinite);
const point = z
  .object({ lat: coordinate, lng: coordinate })
  .refine(inIndia)
  .transform((p) => ({ lat: round5(p.lat), lng: round5(p.lng) }));
const size = (fallback: number) => z.coerce.number().int().min(80).max(640).default(fallback);

const autocompleteQuery = z.object({ city: z.enum(cityKeys), q: z.string().trim().min(QUERY_MIN).max(QUERY_MAX) });
const staticQuery = z.object({
  zoom: z.coerce.number().int().min(12).max(18).default(16),
  w: size(400),
  h: size(240),
  mode: z.enum(["light", "dark"]).default("light"),
});

/** The query string as a plain object (a repeated name keeps its first value). */
function paramsOf(url: URL): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of url.searchParams) if (!(name in out)) out[name] = value;
  return out;
}

export function parseAutocomplete(url: URL) {
  const r = autocompleteQuery.safeParse(paramsOf(url));
  return r.success ? r.data : null;
}

export function parsePoint(url: URL): { lat: number; lng: number } | null {
  const r = point.safeParse(paramsOf(url));
  return r.success ? r.data : null;
}

export function parseStaticMap(url: URL): { center: { lat: number; lng: number }; zoom: number; width: number; height: number; mode: MapMode } | null {
  const center = parsePoint(url);
  const r = staticQuery.safeParse(paramsOf(url));
  if (!center || !r.success) return null;
  return { center, zoom: r.data.zoom, width: r.data.w, height: r.data.h, mode: r.data.mode };
}
