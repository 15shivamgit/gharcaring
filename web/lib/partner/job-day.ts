import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { addDays } from "@/lib/bookings/slots";
import { formatDayIST } from "@/lib/utils/dates";

/** "Today" / "Tomorrow" / "Sat, 6 Dec" for a scheduled day (job cards, job detail, the offer screen). */
export function jobDay(date: string, today: string, locale: Locale, t: Pick<Messages["partner"]["jobs"], "today" | "tomorrow">): string {
  if (date === today) return t.today;
  if (date === addDays(today, 1)) return t.tomorrow;
  return formatDayIST(date, locale);
}
