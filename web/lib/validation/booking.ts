import { z } from "zod";
import { timeSlots } from "@/lib/db/schema/enums";
import { couponCodeInput } from "./coupons";

/*
 * Booking inputs (03-data-model §4, 06-module-booking). Shared by lib/services/bookings.ts and the
 * booking wizard (P2-T06), so both validate the same way. Date/slot business rules (window, lead
 * time, enabled slots) live in lib/bookings/slots.ts because they depend on "now" and settings.
 */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "invalid");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalid");
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

import { CANCEL_REASON_MAX, ISSUE_NOTE_MAX, MAX_ISSUE_TAGS } from "./booking-limits";

export { CANCEL_REASON_MAX, ISSUE_NOTE_MAX, MAX_ISSUE_TAGS };

export const createBookingInput = z.object({
  categoryId: uuid,
  addressId: uuid,
  scheduledDate: date,
  timeSlot: z.enum(timeSlots),
  issueTags: z
    .array(z.string().transform(clean).pipe(z.string().min(1).max(80)))
    .max(MAX_ISSUE_TAGS, "tooMany")
    .default([])
    .transform((tags) => [...new Set(tags)]),
  issueNote: z
    .string()
    .nullish()
    .transform((s) => (s?.trim() ? s.trim() : null))
    .pipe(z.string().max(ISSUE_NOTE_MAX, "tooLong").nullable()),
  /** Generated once per wizard session; a double tap or retry sends the same value. */
  clientRequestId: uuid.nullish().transform((v) => v?.toLowerCase() ?? null),
  /** P9-T01 (06 §17): a coupon or referral code from the last step; applied in the booking transaction. */
  couponCode: couponCodeInput,
  /** P9-T09 (06 §18.3): the customer's plan to pay for this visit (an id only; checked in the booking transaction). */
  customerPlanId: uuid.nullish().transform((v) => v?.toLowerCase() ?? null),
});
export type CreateBookingInput = z.input<typeof createBookingInput>;

export const cancelBookingInput = z.object({
  reason: z
    .string()
    .nullish()
    .transform((s) => (s?.trim() ? clean(s) : null))
    .pipe(z.string().max(CANCEL_REASON_MAX, "tooLong").nullable()),
});

export const rescheduleBookingInput = z.object({
  scheduledDate: date,
  timeSlot: z.enum(timeSlots),
});
export type RescheduleBookingInput = z.input<typeof rescheduleBookingInput>;

// ── Staff actions (P2-T10) ────────────────────────────────────────────────────

export const NOTE_MAX = 1000;
const optionalReason = z
  .string()
  .nullish()
  .transform((s) => (s?.trim() ? clean(s) : null))
  .pipe(z.string().max(CANCEL_REASON_MAX, "tooLong").nullable());

export const adminAssignInput = z.object({ mechanicId: uuid, overrideReason: optionalReason });
export type AdminAssignInput = z.input<typeof adminAssignInput>;

export const adminUnassignInput = z.object({ reason: optionalReason });

export const bookingNoteInput = z.object({
  text: z.string().trim().min(1, "required").max(NOTE_MAX, "tooLong"),
});

/* ─── Assisted booking (P2-T14, 06 §11) ──────────────────────────────────────────────────────── */

/** 10-digit Indian mobile (spaces, +91 or a leading 0 allowed) → E.164. */
export const indianMobile = z
  .string()
  .transform((s) => s.replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, "invalidPhone"))
  .transform((d) => `+91${d}`);

export const assistedSources = ["phone", "whatsapp", "walk_in"] as const;

export const adminCreateBookingInput = createBookingInput
  .omit({ addressId: true })
  .extend({
    phone: indianMobile,
    /** Needed when the number is new or the profile has no name yet. */
    fullName: z
      .string()
      .nullish()
      .transform((s) => (s?.trim() ? clean(s) : null))
      .pipe(z.string().min(2, "tooShort").max(120, "tooLong").nullable()),
    /** Staff read the consent script and the customer agreed (needed for a new customer). */
    verbalConsent: z.boolean().default(false),
    /** A saved address of this customer… */
    addressId: uuid.nullish(),
    /** …or a new one (shape checked with addressInput in the service). */
    newAddress: z.unknown().optional(),
    source: z.enum(assistedSources),
    /** Opened from a lead's "Create phone booking" (AC-T23): the lead is marked converted. */
    leadId: uuid.nullish(),
  })
  .refine((v) => Boolean(v.addressId) !== (v.newAddress !== undefined && v.newAddress !== null), {
    message: "addressRequired",
    path: ["addressId"],
  });
export type AdminCreateBookingInput = z.input<typeof adminCreateBookingInput>;
