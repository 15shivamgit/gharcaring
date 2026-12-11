import { z } from "zod";
import { addDays, isValidDate, istInstant } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";

/*
 * Payout run rules (P7-T06, 09 §6.5). The cut-off is an IST date, inclusive: job entries before
 * the end of that day count; payouts and adjustments count whenever they were made, so recording
 * one clears the row. Payouts run weekly on Mondays (PARKING-LOT Q9), so the default is last Sunday.
 */

export const PAYOUT_TABS = ["pay", "collect", "all"] as const;
export type PayoutTab = (typeof PAYOUT_TABS)[number];

export function parsePayoutTab(value: unknown): PayoutTab {
  return PAYOUT_TABS.find((t) => t === value) ?? "pay";
}

/** Last Sunday in India time (a Sunday itself isn't over yet, so it means the one before). */
export function defaultUntil(now: Date): string {
  const today = todayIST(now);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(today, -(weekday === 0 ? 7 : weekday));
}

/** A valid date up to today, else the default. */
export function parseUntil(value: unknown, now: Date): string {
  return typeof value === "string" && isValidDate(value) && value <= todayIST(now) ? value : defaultUntil(now);
}

/** The instant the cut-off day ends (midnight IST after it). */
export function cutoffOf(until: string): Date {
  return istInstant(addDays(until, 1), 0);
}

/** The note a payout is written with ("up to 2026-12-06"), so screens can show the date in the reader's language. */
export function payoutNote(until: string): string {
  return `up to ${until}`;
}

/** The cut-off date back from a payout's note, or null for any other note. */
export function payoutCutoffOf(note: string | null): string | null {
  const date = /^up to (\d{4}-\d{2}-\d{2})$/.exec(note ?? "")?.[1];
  return date && isValidDate(date) ? date : null;
}

export const PAYOUT_REFERENCE = /^[A-Za-z0-9_-]{4,40}$/;

/** What "Mark paid / received" sends. `amountPaise` is checked against the due amount by the service. */
export const payoutInput = z.object({
  mechanicId: z.string().uuid(),
  until: z.string().refine(isValidDate),
  amountPaise: z.number().int().min(1).max(100_000_000),
  reference: z.string().trim().regex(PAYOUT_REFERENCE),
});
export type PayoutInput = z.output<typeof payoutInput>;

/** Rupees typed by staff ("1,200.50") → paise, or null when it isn't a positive amount with ≤ 2 decimals. */
export function rupeesInput(text: string): number | null {
  const clean = text.replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const paise = Math.round(Number(clean) * 100);
  return paise > 0 ? paise : null;
}
