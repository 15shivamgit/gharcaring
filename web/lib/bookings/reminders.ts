import { timeSlots, type TimeSlot } from "@/lib/db/schema/enums";
import { todayIST } from "@/lib/utils/dates";
import { slotEnd, slotStart } from "./slots";

/*
 * When the booking reminders are due (P6-T05, 03 §7 `booking_reminders`). Pure: the cron asks
 * which slot of today (India time) is due at `now`. Slots start at least 2 h apart, so at most
 * one slot is due for each kind.
 */

/** The customer and the technician are reminded this long before the slot starts. */
export const REMIND_BEFORE_MS = 60 * 60_000;
/** Admins are told when the journey hasn't started this long into the slot. */
export const NOT_STARTED_AFTER_MS = 30 * 60_000;

export type DueSlot = { date: string; slot: TimeSlot; start: Date };

function find(now: Date, due: (start: Date, end: Date) => boolean): DueSlot | null {
  const date = todayIST(now);
  for (const slot of timeSlots) {
    const start = slotStart(date, slot);
    if (due(start, slotEnd(date, slot))) return { date, slot, start };
  }
  return null;
}

/** The slot starting within the next hour: from 60 min before its start until it starts. */
export function reminderSlot(now: Date): DueSlot | null {
  const t = now.getTime();
  return find(now, (start) => t >= start.getTime() - REMIND_BEFORE_MS && t < start.getTime());
}

/** The slot that started at least 30 min ago and hasn't ended. */
export function notStartedSlot(now: Date): DueSlot | null {
  const t = now.getTime();
  return find(now, (start, end) => t >= start.getTime() + NOT_STARTED_AFTER_MS && t < end.getTime());
}
