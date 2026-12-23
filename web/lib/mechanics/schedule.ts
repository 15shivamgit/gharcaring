import { timeSlots, type TimeSlot } from "@/lib/db/schema/enums";
import { intlLocale, type Locale } from "@/lib/i18n/config";

/*
 * Weekly working slots (P9-T03, 06 §3.1). A technician saves the slots they DON'T work; nothing
 * saved = every slot. Weekdays are 0 = Sunday … 6 = Saturday of the India date.
 */

/** Monday first, as the screen shows them. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export type OffSlot = { weekday: number; slot: TimeSlot };

/** "1:15_18" = Monday 3–6 PM. The form's checkbox value and the Set key. */
export const offKey = (weekday: number, slot: TimeSlot) => `${weekday}:${slot}`;

/** Weekday of an India calendar date "YYYY-MM-DD" (the date has no time zone of its own). */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** "Monday" / "सोमवार" (27 Dec 2026 is a Sunday, so 27 + weekday is that weekday). */
export function weekdayName(weekday: number, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale[locale], { timeZone: "UTC", weekday: "long" }).format(new Date(Date.UTC(2026, 11, 27 + weekday)));
}

/** Is this date + slot one the technician doesn't work? */
export function isOffIn(off: ReadonlySet<string>, date: string, slot: TimeSlot): boolean {
  return off.has(offKey(weekdayOf(date), slot));
}

const KEY = /^([0-6]):(.+)$/;

/** The form's "off" values → distinct off slots; null if any value is malformed or there are too many. */
export function readOffSlots(values: unknown): OffSlot[] | null {
  if (!Array.isArray(values) || values.length > 7 * timeSlots.length) return null;
  const seen = new Map<string, OffSlot>();
  for (const value of values) {
    const match = typeof value === "string" ? KEY.exec(value) : null;
    const slot = match?.[2] as TimeSlot | undefined;
    if (!match || !slot || !timeSlots.includes(slot)) return null;
    seen.set(value as string, { weekday: Number(match[1]), slot });
  }
  return [...seen.values()];
}

/** How many enabled slots in the week are still on. */
export function workingSlotCount(off: ReadonlySet<string>, enabled: readonly TimeSlot[]): number {
  return WEEK_ORDER.reduce<number>((n, weekday) => n + enabled.filter((slot) => !off.has(offKey(weekday, slot))).length, 0);
}

/** The days with something off, Monday first: which enabled slots are off, and whether that's the whole day. */
export function offDays(off: ReadonlySet<string>, enabled: readonly TimeSlot[]): { weekday: number; slots: TimeSlot[]; allDay: boolean }[] {
  return WEEK_ORDER.map((weekday) => {
    const slots = enabled.filter((slot) => off.has(offKey(weekday, slot)));
    return { weekday, slots, allDay: slots.length === enabled.length };
  }).filter((d) => d.slots.length > 0);
}
