import type { TimeSlot } from "@/lib/db/schema/enums";
import { todayIST } from "@/lib/utils/dates";

/*
 * Time-slot rules (06-module-booking §3). All slot times are India time.
 *   - bookable from today to today + 14 days
 *   - a same-day slot only if it ends at least 2 h from now
 *   - only slots enabled in app_settings.slots_enabled
 */

export const BOOKING_WINDOW_DAYS = 14;
export const SAME_DAY_MIN_LEAD_MS = 2 * 60 * 60 * 1000;

export const SLOT_HOURS: Record<TimeSlot, readonly [start: number, end: number]> = {
  "09_12": [9, 12],
  "12_15": [12, 15],
  "15_18": [15, 18],
  "18_20": [18, 20],
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-31" + 1 → "2027-01-01" (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isValidDate(date: string): boolean {
  if (!DATE.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

/** The instant an IST slot boundary happens, e.g. ("2026-12-10", 15) → 09:30 UTC. */
export function istInstant(date: string, hour: number): Date {
  return new Date(`${date}T${String(hour).padStart(2, "0")}:00:00+05:30`);
}

export function slotEnd(date: string, slot: TimeSlot): Date {
  return istInstant(date, SLOT_HOURS[slot][1]);
}

export function slotStart(date: string, slot: TimeSlot): Date {
  return istInstant(date, SLOT_HOURS[slot][0]);
}

/** Why a date/slot can't be booked, or null when it can. */
export function slotProblem(
  date: string,
  slot: TimeSlot,
  { now = new Date(), enabled }: { now?: Date; enabled: readonly TimeSlot[] },
): "disabled" | "invalidDate" | "past" | "tooFar" | "tooSoon" | null {
  if (!enabled.includes(slot)) return "disabled";
  if (!isValidDate(date)) return "invalidDate";
  const today = todayIST(now);
  if (date < today) return "past";
  if (date > addDays(today, BOOKING_WINDOW_DAYS)) return "tooFar";
  if (slotEnd(date, slot).getTime() - now.getTime() < SAME_DAY_MIN_LEAD_MS) return "tooSoon";
  return null;
}

/** Start of the IST calendar day containing `now`, as a UTC instant (for "bookings today"). */
export function startOfDayIST(now: Date = new Date()): Date {
  return istInstant(todayIST(now), 0);
}
