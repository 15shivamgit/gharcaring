import { z } from "zod";
import { timeSlots } from "@/lib/db/schema/enums";
import { REVISIT_NOTE_MAX, REVISIT_NOTE_MIN, REVISIT_REASON_MAX, REVISIT_REASON_MIN } from "@/lib/bookings/warranty";

/* Warranty re-visit inputs (P8-T13, 06 §12), checked by lib/services/warranty.ts. */

/** What the customer sends: what is wrong again, and a day + slot. */
export const revisitRequestInput = z
  .object({
    issueNote: z.string().trim().min(REVISIT_NOTE_MIN).max(REVISIT_NOTE_MAX),
    scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalid"),
    timeSlot: z.enum(timeSlots),
  })
  .strict();
export type RevisitRequestInput = z.input<typeof revisitRequestInput>;

/** Staff's decision; a rejection says why (the customer reads it). */
export const revisitReviewInput = z.discriminatedUnion("approve", [
  z.object({ approve: z.literal(true), reason: z.string().nullish() }),
  z.object({ approve: z.literal(false), reason: z.string().trim().min(REVISIT_REASON_MIN).max(REVISIT_REASON_MAX) }),
]);
