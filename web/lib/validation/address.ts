import { z } from "zod";

/*
 * Address input (03-data-model §3 `addresses`). Shared by the server (lib/data/addresses.ts)
 * and the address form (P1-T08), so both validate the same way. Error messages are keys the
 * form maps to hi/en text.
 */

/** Collapses runs of spaces; trims. */
const text = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "required").min(min, "tooShort").max(max, "tooLong"));

/** Optional text: empty → null. */
const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((s) => {
      const v = s?.trim().replace(/\s+/g, " ") ?? "";
      return v === "" ? null : v;
    })
    .pipe(z.string().max(max, "tooLong").nullable());

/** Indian PIN code: 6 digits, never starting with 0. Spaces are ignored ("851 101"). */
export const PINCODE = /^[1-9][0-9]{5}$/;

export const addressInput = z
  .object({
    label: text(1, 40),
    line1: text(3, 255),
    area: text(2, 120),
    landmark: optionalText(120),
    city: text(2, 64),
    pincode: z
      .string()
      .transform((s) => s.replace(/\s+/g, ""))
      .pipe(z.string().min(1, "required").regex(PINCODE, "invalidPincode")),
    // The map pin (P4-T03): both or neither.
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
  })
  .strict()
  .refine((a) => (a.lat === undefined) === (a.lng === undefined) && (a.lat === null) === (a.lng === null), { path: ["lat"], message: "invalid" });

export type AddressInput = z.input<typeof addressInput>;
export type AddressValues = z.output<typeof addressInput>;

export type AddressErrorKey = "required" | "tooShort" | "tooLong" | "invalidPincode" | "invalid";
const KNOWN = new Set<string>(["required", "tooShort", "tooLong", "invalidPincode"]);

/** Field → first error key, for showing a message next to each field. */
export function addressErrors(error: z.ZodError): Partial<Record<keyof AddressValues, AddressErrorKey>> {
  const out: Partial<Record<keyof AddressValues, AddressErrorKey>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0] as keyof AddressValues | undefined;
    if (field && !out[field]) out[field] = KNOWN.has(issue.message) ? (issue.message as AddressErrorKey) : "invalid";
  }
  return out;
}
