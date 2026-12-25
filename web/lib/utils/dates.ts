import { intlLocale, type Locale } from "@/lib/i18n/config";

/** All timestamps are stored in UTC and shown in India time (ADR-012). */
export const APP_TIME_ZONE = "Asia/Kolkata";

type DateInput = Date | string | number;

const toDate = (value: DateInput) => (value instanceof Date ? value : new Date(value));

/** e.g. "2 Dec 2026" / "2 दिस॰ 2026" */
export function formatDateIST(value: DateInput, locale: Locale = "en"): string {
  return new Intl.DateTimeFormat(intlLocale[locale], {
    timeZone: APP_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    numberingSystem: "latn",
  }).format(toDate(value));
}

/** e.g. "December 2026" / "दिसंबर 2026" (in India time: 31 Dec 20:00 UTC is already January). */
export function formatMonthIST(value: DateInput, locale: Locale = "en"): string {
  return new Intl.DateTimeFormat(intlLocale[locale], {
    timeZone: APP_TIME_ZONE,
    month: "long",
    year: "numeric",
    numberingSystem: "latn",
  }).format(toDate(value));
}

/** e.g. "2 Dec 2026, 4:30 pm" */
export function formatDateTimeIST(value: DateInput, locale: Locale = "en"): string {
  return new Intl.DateTimeFormat(intlLocale[locale], {
    timeZone: APP_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    numberingSystem: "latn",
  }).format(toDate(value));
}

/** e.g. "4:30 pm" */
export function formatTimeIST(value: DateInput, locale: Locale = "en"): string {
  return new Intl.DateTimeFormat(intlLocale[locale], {
    timeZone: APP_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    numberingSystem: "latn",
  }).format(toDate(value));
}

/** A wall-clock "HH:MM" (IST, e.g. store hours) → "7:00 pm". Formatted in UTC so nothing shifts. */
export function formatClock(hhmm: string, locale: Locale = "en"): string {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return new Intl.DateTimeFormat(intlLocale[locale], {
    timeZone: "UTC",
    hour: "numeric",
    minute: "2-digit",
    numberingSystem: "latn",
  }).format(new Date(Date.UTC(2000, 0, 1, h, m)));
}

/** Calendar date (YYYY-MM-DD) in India time — used for "today" checks and slot rules. */
export function todayIST(now: DateInput = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(toDate(now));
}

/** A calendar date stored as YYYY-MM-DD (e.g. a booking's scheduled day): "Thu, 4 Dec". */
export function formatDayIST(date: string, locale: Locale = "en"): string {
  return new Intl.DateTimeFormat(intlLocale[locale], {
    timeZone: "UTC", // the string already is the India day; don't shift it
    weekday: "short",
    day: "numeric",
    month: "short",
    numberingSystem: "latn",
  }).format(new Date(`${date}T00:00:00Z`));
}
