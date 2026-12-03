import type { TimeSlot } from "@/lib/db/schema/enums";
import { timeSlots } from "@/lib/db/schema/enums";
import { addDays, slotProblem } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";

/** Date pills shown in step 3 (08-screens: next 7 days). Booking itself allows up to +14 (06 §3). */
export const WIZARD_DAYS = 7;

export type DayOption = { date: string; slots: { slot: TimeSlot; available: boolean }[] };

/** Days from today with each enabled slot marked available or not (06 §3 rules). */
export function bookableDays(enabled: readonly TimeSlot[], now: Date = new Date(), days = WIZARD_DAYS): DayOption[] {
  const today = todayIST(now);
  const slots = timeSlots.filter((s) => enabled.includes(s));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i);
    return { date, slots: slots.map((slot) => ({ slot, available: slotProblem(date, slot, { now, enabled }) === null })) };
  });
}
