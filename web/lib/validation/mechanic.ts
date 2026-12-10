import { z } from "zod";
import { documentTypes, idKinds } from "@/lib/db/schema/enums";
import { indianMobile } from "./booking";
import { PAUSE_LENGTHS } from "@/lib/partners/performance";

/*
 * Mechanic onboarding input (P3-T01, 03-data-model `mechanics`, FR-M-01…03). Shared by the
 * services and the onboarding wizard (P3-T02/T03). The profile schema is a strict allow-list:
 * status, ratings, employment type, store and review fields can never come from the mechanic.
 * Every key is optional so each wizard step saves only its own fields; an absent key is left
 * unchanged (no defaults here — zod would otherwise fill them in on partial updates).
 */

/** Languages a technician can list (FR-M-01). Codes, shown translated in the UI. */
export const MECHANIC_LANGUAGES = ["hi", "en", "mai", "bho", "mag", "ur"] as const;

export const SERVICE_RADIUS_KM = { min: 3, max: 20 } as const;

const text = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "required").min(min, "tooShort").max(max, "tooLong"));

/** Empty → null (clears the value). */
const optionalText = (max: number) =>
  z
    .string()
    .nullable()
    .transform((s) => {
      const v = s?.trim().replace(/\s+/g, " ") ?? "";
      return v === "" ? null : v;
    })
    .pipe(z.string().max(max, "tooLong").nullable());

/** UPI VPA, e.g. ramesh.k@okaxis. */
export const UPI_ID = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
/** IFSC: 4 letters, 0, 6 letters/digits. */
export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const nullableMatch = (re: RegExp, message: string, normalise: (s: string) => string = (s) => s) =>
  z
    .string()
    .nullable()
    .transform((s) => {
      const v = s === null ? "" : normalise(s.trim());
      return v === "" ? null : v;
    })
    .pipe(z.string().regex(re, message).nullable());

export const mechanicProfileInput = z
  .object({
    fullName: text(2, 120).optional(),
    experienceYears: z.number().int().min(0).max(60).optional(),
    bio: optionalText(500).optional(),
    baseCity: text(2, 64).optional(),
    serviceRadiusKm: z.number().int().min(SERVICE_RADIUS_KM.min).max(SERVICE_RADIUS_KM.max).optional(),
    languages: z
      .array(z.enum(MECHANIC_LANGUAGES))
      .min(1, "required")
      .max(MECHANIC_LANGUAGES.length)
      .transform((l) => [...new Set(l)])
      .optional(),
    idKind: z.enum(idKinds).optional(),
    upiId: nullableMatch(UPI_ID, "invalidUpi").optional(),
    bankAccountName: optionalText(120).optional(),
    /** Full number in; only the last 4 digits are kept until Phase 7. */
    bankAccountNumber: nullableMatch(/^\d{9,18}$/, "invalidAccount", (s) => s.replace(/[\s-]/g, "")).optional(),
    bankIfsc: nullableMatch(IFSC, "invalidIfsc", (s) => s.toUpperCase()).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    // Bank details go together: all three, or (to clear them) none.
    const bank = [v.bankAccountName, v.bankAccountNumber, v.bankIfsc];
    const given = bank.filter((b) => b !== undefined);
    if (given.length === 0) return;
    const filled = given.filter((b) => b !== null).length;
    if (given.length !== 3 || (filled !== 0 && filled !== 3)) {
      ctx.addIssue({ code: "custom", message: "bankIncomplete", path: ["bankAccountNumber"] });
    }
  });

export type MechanicProfileInput = z.input<typeof mechanicProfileInput>;

export const mechanicSkillsInput = z
  .array(z.uuid())
  .min(1, "required")
  .max(20)
  .transform((ids) => [...new Set(ids)]);

export const documentTypeInput = z.enum(documentTypes);

const reason = z
  .string()
  .transform((s) => s.trim())
  .pipe(z.string().min(5, "tooShort").max(500, "tooLong"));

export const reviewMechanicInput = z
  .object({
    approve: z.boolean(),
    reason: reason.optional(),
    /** On reject: the documents the mechanic must upload again. */
    rejectDocs: z.array(z.enum(documentTypes)).max(documentTypes.length).optional(),
  })
  .strict()
  .refine((v) => v.approve || v.reason !== undefined, { message: "reasonRequired", path: ["reason"] });

export type ReviewMechanicInput = z.input<typeof reviewMechanicInput>;

export const setMechanicStatusInput = z
  .object({ status: z.enum(["suspended", "approved"]), reason: reason.optional() })
  .strict()
  .refine((v) => v.status !== "suspended" || v.reason !== undefined, { message: "reasonRequired", path: ["reason"] });

/** Quality actions (AC-T06, 09 §6.3): a warning and a pause need a reason; ending a pause early may have one. */
export const warnMechanicInput = z.object({ reason }).strict();
export const pauseMechanicInput = z.object({ length: z.enum(PAUSE_LENGTHS), reason }).strict();
export const endPauseInput = z.object({ reason: reason.optional() }).strict();

/** Assisted onboarding by staff (P3-T14, FR-D-14): who is being registered. */
export const startAssistedOnboardingInput = z
  .object({
    phone: indianMobile,
    /** Needed when the number is new or the profile has no name yet. */
    fullName: z
      .string()
      .nullish()
      .transform((s) => (s?.trim() ? s.trim().replace(/\s+/g, " ") : null))
      .pipe(z.string().min(2, "tooShort").max(120, "tooLong").nullable()),
    /** Staff explained the privacy notice and the mechanic agreed (needed for a new account). */
    verbalConsent: z.boolean().default(false),
    /** Opened from a lead's "Start partner onboarding" (AC-T23): the lead is marked converted. */
    leadId: z.uuid().nullish(),
  })
  .strict();
export type StartAssistedOnboardingInput = z.input<typeof startAssistedOnboardingInput>;

/**
 * Staff adding an in-house technician (P3-T15, ADR-028): salaried, approved at once, no
 * documents or payout details. Verbal consent is checked by the service (new accounts only).
 */
export const inHouseTechnicianInput = z
  .object({
    phone: indianMobile,
    fullName: text(2, 120),
    verbalConsent: z.boolean().default(false),
    storeId: z.uuid(),
    categoryIds: mechanicSkillsInput,
  })
  .strict();
export type InHouseTechnicianInput = z.input<typeof inHouseTechnicianInput>;
