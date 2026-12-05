import { z } from "zod";

/*
 * Job inputs from the partner app (P3-T07; 06-module-booking §2, §6). Shared by lib/services/jobs.ts
 * and the job screens (P3-T08+), so both check the same limits.
 */

const clean = (s: string) => s.trim().replace(/\s+/g, " ");

export const ESTIMATE_MAX_ITEMS = 20;
export const ESTIMATE_ITEM_NAME_MAX = 80;
/** ₹50,000 per line (06 §2). */
export const ESTIMATE_ITEM_MAX_PAISE = 5_000_000;
export const ESTIMATE_NOTE_MAX = 500;
export const REJECT_REASON_MAX = 500;

const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((s) => (s?.trim() ? s.trim() : null))
    .pipe(z.string().max(max, "tooLong").nullable());

export const estimateItemInput = z.object({
  kind: z.enum(["part", "labour"]),
  name: z.string().transform(clean).pipe(z.string().min(1).max(ESTIMATE_ITEM_NAME_MAX)),
  amountPaise: z.number().int().min(0).max(ESTIMATE_ITEM_MAX_PAISE),
  /** The rate-card item it was picked from (06 §6); omit for a custom item. */
  rateKey: z.string().trim().min(1).max(64).nullish().transform((k) => k ?? null),
});

export const submitEstimateInput = z.object({
  items: z.array(estimateItemInput).min(1).max(ESTIMATE_MAX_ITEMS),
  note: optionalText(ESTIMATE_NOTE_MAX),
});
export type SubmitEstimateInput = z.input<typeof submitEstimateInput>;

export const respondEstimateInput = z.object({
  approve: z.boolean(),
  reason: optionalText(REJECT_REASON_MAX),
});

/** What the mechanic can record in v1; Razorpay payments arrive by webhook (Phase 7). */
export const collectedPaymentInput = z.object({
  method: z.enum(["cash", "upi_direct"]),
  amountPaise: z.number().int().min(0),
});

/** The phone's position when marking arrival. */
export const positionInput = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const START_OTP = /^\d{4}$/;
