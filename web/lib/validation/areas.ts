import { z } from "zod";
import { CITIES } from "@/lib/catalog/cities";
import { INDIA_BOUNDS } from "@/lib/geo/india";
import { AREA_RADIUS_MAX_KM, AREA_RADIUS_MIN_KM } from "@/lib/areas/rules";

/*
 * Service area input (03 `service_areas`, P4-T05). The admin area form sends every field, so create
 * and update use the same schema. Messages are keys the form maps to text.
 */

const cityNames = CITIES.map((c) => c.en) as [string, ...string[]];

/** A typed-in number ("25.4182") or a number; 6 decimals. */
const number = (min: number, max: number, digits: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? Number.NaN : Number(v.trim())) : v),
    z
      .number("required")
      .min(min, "outOfRange")
      .max(max, "outOfRange")
      .transform((n) => Math.round(n * 10 ** digits) / 10 ** digits),
  );

export const areaInput = z
  .object({
    city: z.enum(cityNames, "city"),
    centerLat: number(INDIA_BOUNDS.lat.min, INDIA_BOUNDS.lat.max, 6),
    centerLng: number(INDIA_BOUNDS.lng.min, INDIA_BOUNDS.lng.max, 6),
    radiusKm: number(AREA_RADIUS_MIN_KM, AREA_RADIUS_MAX_KM, 2),
    isActive: z.boolean(),
  })
  .strict();

export type AreaInput = z.input<typeof areaInput>;
export type AreaData = z.output<typeof areaInput>;
export type AreaField = keyof AreaData;

/** Field → its first error key (`required`, `outOfRange`, `city`). */
export function areaErrors(error: z.ZodError): Partial<Record<AreaField, string>> {
  const out: Partial<Record<AreaField, string>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0] as AreaField | undefined;
    if (field && !out[field]) out[field] = issue.message === "outOfRange" || issue.message === "city" ? issue.message : "required";
  }
  return out;
}
