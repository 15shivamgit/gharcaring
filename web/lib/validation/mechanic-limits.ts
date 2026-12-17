/*
 * Partner-onboarding constants shared by lib/validation/mechanic.ts and the onboarding steps, in
 * a module without zod so the schema library never ships to the browser (P8-T06, guides/04).
 */

export const MECHANIC_LANGUAGES = ["hi", "en", "mai", "bho", "mag", "ur"] as const;

export const SERVICE_RADIUS_KM = { min: 3, max: 20 } as const;

/** UPI VPA, e.g. ramesh.k@okaxis. */
export const UPI_ID = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
/** IFSC: 4 letters, 0, 6 letters/digits. */
export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
