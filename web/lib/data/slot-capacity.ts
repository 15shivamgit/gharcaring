import "server-only";
import { and, eq, inArray, isNull, ne, notInArray } from "drizzle-orm";
import { requireDb, type Db, type Tx } from "@/lib/db/client";
import { bookings, mechanicSkills, mechanicWeeklyOff, mechanics, profiles } from "@/lib/db/schema";
import type { TimeSlot } from "@/lib/db/schema/enums";
import { FINAL_STATUSES } from "@/lib/bookings/state";
import { capacityKey, fullSlots, type CapacityPool } from "@/lib/bookings/capacity";
import { offKey } from "@/lib/mechanics/schedule";
import type { Actor } from "@/lib/auth/actor";
import { AppError } from "@/lib/errors";
import { getSetting } from "./settings";

/*
 * Slot capacity per city (P9-T04, 06 §3.2): who could take a booking of this service in this city
 * on these dates, and what is already waiting. Read by the wizard and reschedule screens, and by
 * createBooking / rescheduleBooking inside their transaction.
 */

type Query = { city: string; categoryId: string; dates: readonly string[]; ignoreBookingId?: string };

export async function loadCapacityPool(db: Db | Tx, { city, categoryId, dates, ignoreBookingId }: Query): Promise<CapacityPool> {
  const notThis = ignoreBookingId ? ne(bookings.id, ignoreBookingId) : undefined;
  const techRows = await db
    .select({ id: mechanics.id })
    .from(mechanics)
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .innerJoin(mechanicSkills, and(eq(mechanicSkills.mechanicId, mechanics.id), eq(mechanicSkills.categoryId, categoryId)))
    .where(and(eq(mechanics.status, "approved"), isNull(profiles.deletedAt), eq(mechanics.baseCity, city)));
  const ids = techRows.map((t) => t.id);

  const [offRows, busyRows, waitingRows] = await Promise.all([
    ids.length
      ? db
          .select({ id: mechanicWeeklyOff.mechanicId, weekday: mechanicWeeklyOff.weekday, slot: mechanicWeeklyOff.timeSlot })
          .from(mechanicWeeklyOff)
          .where(inArray(mechanicWeeklyOff.mechanicId, ids))
      : [],
    ids.length && dates.length
      ? db
          .select({ id: bookings.mechanicId, date: bookings.scheduledDate, slot: bookings.timeSlot })
          .from(bookings)
          .where(and(inArray(bookings.mechanicId, ids), inArray(bookings.scheduledDate, [...dates]), notInArray(bookings.status, [...FINAL_STATUSES]), notThis))
      : [],
    dates.length
      ? db
          .select({ date: bookings.scheduledDate, slot: bookings.timeSlot })
          .from(bookings)
          .where(
            and(
              eq(bookings.city, city),
              eq(bookings.categoryId, categoryId),
              inArray(bookings.scheduledDate, [...dates]),
              eq(bookings.status, "pending"),
              isNull(bookings.mechanicId),
              notThis,
            ),
          )
      : [],
  ]);

  const off = new Map<string, Set<string>>();
  for (const r of offRows) off.set(r.id, (off.get(r.id) ?? new Set()).add(offKey(r.weekday, r.slot)));
  const waiting = new Map<string, number>();
  for (const r of waitingRows) waiting.set(capacityKey(r.date, r.slot), (waiting.get(capacityKey(r.date, r.slot)) ?? 0) + 1);
  return {
    techs: ids.map((id) => ({ id, off: off.get(id) ?? new Set() })),
    busy: new Set(busyRows.filter((r) => r.id !== null).map((r) => `${r.id}|${capacityKey(r.date, r.slot)}`)),
    waiting,
  };
}

/**
 * The customer's screens (wizard step 3, reschedule): the Full `capacityKey`s per city (lower-cased),
 * for the given cities. Empty while `slot_capacity_enabled` is off.
 */
export async function fullSlotsByCity(
  actor: Actor,
  { cities, categoryId, dates, slots, ignoreBookingId }: { cities: readonly string[]; categoryId: string; dates: readonly string[]; slots: readonly TimeSlot[]; ignoreBookingId?: string },
): Promise<Record<string, string[]>> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  if (!(await getSetting("slot_capacity_enabled"))) return {};
  const db = requireDb();
  const unique = [...new Map(cities.filter(Boolean).map((c) => [c.toLowerCase(), c])).entries()];
  const entries = await Promise.all(
    unique.map(async ([key, city]) => [key, fullSlots(await loadCapacityPool(db, { city, categoryId, dates, ignoreBookingId }), dates, slots)] as const),
  );
  return Object.fromEntries(entries);
}
