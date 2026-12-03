import { z } from "zod";
import { timeSlots } from "@/lib/db/schema/enums";

/*
 * Booking inputs (03-data-model §4, 06-module-booking). Shared by lib/services/bookings.ts and the
 * booking wizard (P2-T06), so both validate the same way. Date/slot business rules (window, lead
 * time, enabled slots) live in lib/bookings/slots.ts because they depend on "now" and settings.
 */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "invalid");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalid");
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

export const MAX_ISSUE_TAGS = 10;
export const ISSUE_NOTE_MAX = 500;
export const CANCEL_REASON_MAX = 500;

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
