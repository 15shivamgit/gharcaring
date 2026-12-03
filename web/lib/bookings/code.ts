import { APP_TIME_ZONE } from "@/lib/utils/dates";

/*
 * Booking codes (03-data-model §3 bookings.code): "GC" + YYMM in India time + "-" + a 5-digit
 * monthly sequence, e.g. GC2612-00042. Short enough to read out on the phone.
 */

export const BOOKING_CODE = /^GC\d{4}-\d{5}$/;
export const MAX_MONTHLY_SEQ = 99_999;

/** "2612" for any instant in December 2026, India time (so 1 Jan 00:30 IST is already "2701"). */
export function istYymm(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "2-digit", month: "2-digit" })
    .formatToParts(now)
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.year}${parts.month}`;
}

export function formatBookingCode(yymm: string, seq: number): string {
  if (!/^\d{4}$/.test(yymm) || !Number.isInteger(seq) || seq < 1 || seq > MAX_MONTHLY_SEQ) {
    throw new Error(`Invalid booking code parts ${yymm}/${seq}`);
  }
  return `GC${yymm}-${String(seq).padStart(5, "0")}`;
}
