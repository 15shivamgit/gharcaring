import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatClock } from "@/lib/utils/dates";
import { weekdays } from "@/lib/db/schema/enums";
import type { OpeningHours } from "@/lib/db/schema/stores";

type HoursText = { hours: string; closedOn: string; openAllWeek: string };

/** "9:00 am – 7:00 pm · Closed on Sun" for the Contact page and the admin list (P3-T15). */
export function hoursLines(h: OpeningHours, locale: Locale, t: HoursText, days: Record<(typeof weekdays)[number], string>): [string, string] {
  const time = fmt(t.hours, { open: formatClock(h.open, locale), close: formatClock(h.close, locale) });
  const closed = weekdays.filter((d) => h.closed.includes(d));
  return [time, closed.length ? fmt(t.closedOn, { days: closed.map((d) => days[d]).join(", ") }) : t.openAllWeek];
}

/** Google Maps directions to a point (05-external-services §4 style deep link). */
export const directionsHref = ({ lat, lng }: { lat: number; lng: number }) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
