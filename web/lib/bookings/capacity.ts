import type { TimeSlot } from "@/lib/db/schema/enums";
import { isOffIn } from "@/lib/mechanics/schedule";

/*
 * Slot capacity per city (P9-T04, 06 §3.2): a slot is Full for a service when the free technicians
 * (skilled, in the city, working that slot, no job then) are no more than the bookings still
 * waiting for one. The query lives in lib/data/slot-capacity.ts; this is the counting.
 */

/** "2026-12-24|09_12": one date + slot. */
export const capacityKey = (date: string, slot: TimeSlot) => `${date}|${slot}`;

export type CapacityPool = {
  /** Skilled technicians in the city, with the `offKey`s of the slots they don't work. */
  techs: readonly { id: string; off: ReadonlySet<string> }[];
  /** `${technicianId}|${date}|${slot}` for each unfinished booking assigned to them. */
  busy: ReadonlySet<string>;
  /** How many of the service's bookings wait for a technician, by `capacityKey`. */
  waiting: ReadonlyMap<string, number>;
};

/** Free technicians minus waiting bookings in this date + slot (≤ 0 = Full). */
export function roomIn(pool: CapacityPool, date: string, slot: TimeSlot): number {
  const free = pool.techs.filter((t) => !isOffIn(t.off, date, slot) && !pool.busy.has(`${t.id}|${capacityKey(date, slot)}`)).length;
  return free - (pool.waiting.get(capacityKey(date, slot)) ?? 0);
}

/** The `capacityKey`s that are Full among these dates and slots. */
export function fullSlots(pool: CapacityPool, dates: readonly string[], slots: readonly TimeSlot[]): string[] {
  return dates.flatMap((date) => slots.filter((slot) => roomIn(pool, date, slot) <= 0).map((slot) => capacityKey(date, slot)));
}
