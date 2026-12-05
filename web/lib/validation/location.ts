import { z } from "zod";
import { INDIA_BOUNDS } from "@/lib/geo/india";

/*
 * `POST /api/partner/location` body (P4-T06, 03-data-model `updateMechanicLocation`). The app
 * sends what `toLastKnownFix` builds; the server checks it again. Accuracy above 1 km is valid
 * input but isn't saved (the service decides).
 */
export const mechanicLocationInput = z
  .object({
    lat: z.number().min(INDIA_BOUNDS.lat.min).max(INDIA_BOUNDS.lat.max),
    lng: z.number().min(INDIA_BOUNDS.lng.min).max(INDIA_BOUNDS.lng.max),
    heading: z
      .number()
      .min(0)
      .lt(360)
      .transform((n) => Math.round(n) % 360)
      .nullish()
      .transform((n) => n ?? null),
    accuracy: z
      .number()
      .min(0)
      .transform((n) => Math.round(n))
      .nullish()
      .transform((n) => n ?? null),
  })
  .strict();

export type MechanicLocationInput = z.input<typeof mechanicLocationInput>;
