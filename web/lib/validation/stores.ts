import { z } from "zod";
import { weekdays } from "@/lib/db/schema/enums";
import { INDIA_BOUNDS } from "@/lib/geo/india";
import { indianMobile } from "./booking";

/*
 * Store input (03-data-model `stores`, P3-T15). Shared by lib/data/stores.ts and the admin store
 * form. The form sends every field, so create and update use the same schema; an update then
 * writes only the fields that change.
 */

const text = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "required").min(min, "tooShort").max(max, "tooLong"));

/** IST, 24-hour. */
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const openingHoursInput = z
  .object({
    open: z.string().regex(HHMM, "time"),
    close: z.string().regex(HHMM, "time"),
    // Open at least one day a week; kept in weekday order.
    closed: z
      .array(z.enum(weekdays))
      .max(weekdays.length - 1)
      .transform((days) => weekdays.filter((d) => days.includes(d))),
  })
  .strict()
  .refine((h) => h.open < h.close, { path: ["close"], message: "closeBeforeOpen" });

/** "" / null → null; a typed-in string → number. India's bounding box, 6 decimals. */
const coordinate = (min: number, max: number) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : typeof v === "string" ? Number(v.trim()) : v),
    z
      .number()
      .min(min, "outOfRange")
      .max(max, "outOfRange")
      .transform((n) => Math.round(n * 1e6) / 1e6)
      .nullable(),
  );

export const storeInput = z
  .object({
    name: text(2, 120),
    city: text(2, 64),
    address: text(5, 300),
    phone: z
      .string()
      .nullish()
      .transform((s) => (s?.trim() ? s : null))
      .pipe(indianMobile.nullable()),
    openingHours: openingHoursInput,
    lat: coordinate(INDIA_BOUNDS.lat.min, INDIA_BOUNDS.lat.max),
    lng: coordinate(INDIA_BOUNDS.lng.min, INDIA_BOUNDS.lng.max),
    isActive: z.boolean(),
  })
  .strict()
  .refine((s) => (s.lat === null) === (s.lng === null), { path: ["lat"], message: "locationPair" });

export type StoreInput = z.input<typeof storeInput>;
export type StoreData = z.output<typeof storeInput>;
