import type { TimeSlot } from "@/lib/db/schema/enums";
import { timeSlots } from "@/lib/db/schema/enums";
import { addDays, slotProblem } from "@/lib/bookings/slots";
import { formatDayIST, todayIST } from "@/lib/utils/dates";
import type { Locale } from "@/lib/i18n/config";

/** Date pills shown in step 3 (08-screens: next 7 days). Booking itself allows up to +14 (06 §3). */
export const WIZARD_DAYS = 7;

/** `full`: no technician free for this service in the city (P9-T04, 06 §3.2) — shown as Full. */
export type DayOption = { date: string; slots: { slot: TimeSlot; available: boolean; full?: boolean }[] };

/** Days from today with each enabled slot marked available or not (06 §3 rules). */
export function bookableDays(enabled: readonly TimeSlot[], now: Date = new Date(), days = WIZARD_DAYS): DayOption[] {
  const today = todayIST(now);
  const slots = timeSlots.filter((s) => enabled.includes(s));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i);
    return { date, slots: slots.map((slot) => ({ slot, available: slotProblem(date, slot, { now, enabled }) === null })) };
  });
}

/** The same days with these `capacityKey`s ("date|slot") marked Full and not available (P9-T04). */
export function markFull<D extends DayOption>(days: readonly D[], full: readonly string[] | undefined): D[] {
  if (!full?.length) return [...days];
  const set = new Set(full);
  return days.map((d) => ({
    ...d,
    slots: d.slots.map((s) => (s.available && set.has(`${d.date}|${s.slot}`) ? { ...s, available: false, full: true } : s)),
  }));
}

/** bookableDays with pill labels: "Today", "Tomorrow", then "Sat, 5 Dec". */
export function labelledBookableDays(
  enabled: readonly TimeSlot[],
  { locale, today: todayLabel, tomorrow }: { locale: Locale; today: string; tomorrow: string },
  now: Date = new Date(),
) {
  const today = todayIST(now);
  return bookableDays(enabled, now).map((d) => ({
    ...d,
    label: d.date === today ? todayLabel : d.date === addDays(today, 1) ? tomorrow : formatDayIST(d.date, locale),
  }));
}
