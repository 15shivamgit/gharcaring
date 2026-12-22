import { z } from "zod";
import { SCRAP_DECLINE_REASON_MAX, SCRAP_MAX_LINES, SCRAP_NOTE_MAX } from "@/lib/scrap/rules";

/* Scrap pickup inputs (P8-T18, 06 §16); the amounts are worked out from the rates on the server. */

const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((s) => (s?.trim() ? s.trim() : null))
    .pipe(z.string().max(max, "tooLong").nullable());

export const submitScrapOfferInput = z.object({
  items: z
    .array(z.object({ key: z.string().regex(/^[a-z0-9_]{2,40}$/), qty: z.number().int().min(1) }))
    .min(1)
    .max(SCRAP_MAX_LINES),
  note: optionalText(SCRAP_NOTE_MAX),
});
export type SubmitScrapOfferInput = z.input<typeof submitScrapOfferInput>;

export const respondScrapOfferInput = z.object({
  accept: z.boolean(),
  reason: optionalText(SCRAP_DECLINE_REASON_MAX),
});

export const scrapPaidInput = z.object({
  method: z.enum(["cash", "upi_direct"]),
  amountPaise: z.number().int().min(0),
});
