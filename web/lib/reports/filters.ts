import { addDays, isValidDate, istInstant } from "@/lib/bookings/slots";
import { bookingSources, type BookingSource } from "@/lib/db/schema/enums";
import { todayIST } from "@/lib/utils/dates";

/*
 * Report filters (P8-T14, 09 §6.7): the URL query of /admin/reports/*, IST days, inclusive.
 * Default the 7 days ending today; at most 180 days (analytics_events' retention); never after today.
 */

export const REPORT_DEFAULT_DAYS = 7;
export const REPORT_MAX_DAYS = 180;
const TEXT_MAX = 80;

export type ReportFilters = {
  from: string;
  to: string;
  city: string | null;
  /** A service slug (both reports). */
  service: string | null;
  /** Funnel: the entry source (`google`, `direct`…). */
  source: string | null;
  /** Funnel: `en` / `hi` (`?lang=`). */
  locale: "en" | "hi" | null;
  /** Operations: who created the booking. */
  bookingSource: BookingSource | null;
};

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const slug = (value: unknown) => {
  const v = str(value).slice(0, TEXT_MAX);
  return /^[a-z0-9_-]+$/i.test(v) ? v : null;
};

function day(value: unknown, fallback: string, today: string): string {
  const v = str(value);
  return isValidDate(v) && v <= today ? v : fallback;
}

/** Days from `from` to `to`, counting both (2026-12-01 → 2026-12-07 = 7). */
export function daysIn(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export function parseReportFilters(query: Record<string, unknown>, now: Date): ReportFilters {
  const today = todayIST(now);
  const to = day(query.to, today, today);
  let from = day(query.from, addDays(to, -(REPORT_DEFAULT_DAYS - 1)), today);
  if (from > to) from = to;
  if (daysIn(from, to) > REPORT_MAX_DAYS) from = addDays(to, -(REPORT_MAX_DAYS - 1));
  const city = str(query.city).slice(0, TEXT_MAX);
  const locale = query.lang === "en" || query.lang === "hi" ? query.lang : null;
  return {
    from,
    to,
    city: city || null,
    service: slug(query.service),
    source: slug(query.source),
    locale,
    bookingSource: bookingSources.find((s) => s === query.bookingSource) ?? null,
  };
}

/** The instants an IST date range covers: [start of `from`, start of the day after `to`). */
export function reportRange(from: string, to: string): { start: Date; end: Date } {
  return { start: istInstant(from, 0), end: istInstant(addDays(to, 1), 0) };
}

/** Every IST day from `from` to `to`, oldest first. */
export function daysOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The Monday (IST calendar) of the week a day is in. */
export function weekStart(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

/** The cities a report covers: the picked one when it is inside the staff member's scope, else the scope (null = all). */
export function reportCities(scope: readonly string[] | null, city: string | null): string[] | null {
  if (city && (!scope || scope.includes(city))) return [city];
  return scope ? [...scope] : null;
}
