import { z } from "zod";
import { INDIA_BOUNDS } from "@/lib/geo/india";

const fixFields = {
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
};

/*
 * `POST /api/partner/location` body (P4-T06, 03-data-model `updateMechanicLocation`). The app
 * sends what `toLastKnownFix` builds; the server checks it again. Accuracy above 1 km is valid
 * input but isn't saved (the service decides).
 */
export const mechanicLocationInput = z.object(fixFields).strict();

export type MechanicLocationInput = z.input<typeof mechanicLocationInput>;

/*
 * `POST /api/bookings/[id]/location` body (P5-T01, 03-data-model `shareJourneyLocation`, 07 §3):
 * the journey sender's latest fix. Speed comes in m/s, as the GPS gives it, and is kept in km/h
 * (rounded); above 100 m/s (360 km/h) it is a GPS glitch. Accuracy above 100 m is valid input but
 * isn't saved (the service decides).
 */
export const journeyLocationInput = z
  .object({
    ...fixFields,
    speed: z
      .number()
      .min(0)
      .max(100)
      .transform((mps) => Math.round(mps * 3.6))
      .nullish()
      .transform((n) => n ?? null),
  })
  .strict();

export type JourneyLocationInput = z.input<typeof journeyLocationInput>;
