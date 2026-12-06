import "server-only";
import { and, eq, isNotNull, lt, notExists, sql, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings } from "@/lib/db/schema";
import { notStartedSlot, reminderSlot, REMIND_BEFORE_MS, type DueSlot } from "@/lib/bookings/reminders";
import { notifyBookingEvent } from "./notify";

/*
 * Booking reminders (P6-T05, 03 §7 `booking_reminders`, 06 §13). For `assigned` bookings of the
 * slot that is due:
 *   - an hour before it starts: the customer and the technician are reminded (`slot_reminder`);
 *   - 30 min into it, the journey not started: every admin is told (`not_started_alert`).
 * Each sends once: a staff-only marker event per booking, day and slot (a rescheduled booking is
 * due again), checked again under the booking's row lock so two runs at once send one.
 */

const BATCH = 200;

type Marker = "slot_reminder" | "not_started_alert";

/** This marker for the booking's day and slot. */
const markerFor = (bookingId: typeof bookings.id | string, event: Marker, due: DueSlot): SQL =>
  and(
    eq(bookingEvents.bookingId, bookingId),
    eq(bookingEvents.event, event),
    sql`JSON_UNQUOTE(JSON_EXTRACT(${bookingEvents.payload}, '$.date')) = ${due.date}`,
    sql`JSON_UNQUOTE(JSON_EXTRACT(${bookingEvents.payload}, '$.slot')) = ${due.slot}`,
  )!;

export async function sendBookingReminders({ now = new Date() }: { now?: Date } = {}): Promise<{ reminded: number; alerted: number }> {
  const remind = reminderSlot(now);
  const late = notStartedSlot(now);
  return {
    reminded: remind ? await markDue("slot_reminder", remind, now) : 0,
    alerted: late ? await markDue("not_started_alert", late, now) : 0,
  };
}

async function markDue(event: Marker, due: DueSlot, now: Date): Promise<number> {
  const db = requireDb();
  const eligible = and(
    eq(bookings.status, "assigned"), // the journey hasn't started
    isNotNull(bookings.mechanicId),
    eq(bookings.scheduledDate, due.date),
    eq(bookings.timeSlot, due.slot),
    // Assigned within the reminder hour: the assignment message has just said the same.
    event === "slot_reminder" ? lt(bookings.assignedAt, new Date(due.start.getTime() - REMIND_BEFORE_MS)) : undefined,
  );
  const rows = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eligible, notExists(db.select({ one: sql`1` }).from(bookingEvents).where(markerFor(bookings.id, event, due)))))
    .orderBy(bookings.id)
    .limit(BATCH);

  const minutesLate = Math.floor((now.getTime() - due.start.getTime()) / 60_000);
  let done = 0;
  for (const row of rows) {
    const added = await withTxRetry(() =>
      db.transaction(async (tx) => {
        // Locked and read again: it may have moved on since the list was read.
        const [still] = await tx.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.id, row.id), eligible)).for("update");
        if (!still) return false;
        const [already] = await tx.select({ id: bookingEvents.id }).from(bookingEvents).where(markerFor(row.id, event, due)).limit(1);
        if (already) return false;
        const payload = { date: due.date, slot: due.slot, ...(event === "not_started_alert" ? { minutesLate } : {}) };
        await tx.insert(bookingEvents).values({ bookingId: row.id, actorType: "system", event, payload, createdAt: now });
        await notifyBookingEvent(tx, { bookingId: row.id, event, actor: "system", payload, extra: event === "not_started_alert" ? { minutes: minutesLate } : undefined, now });
        return true;
      }),
    );
    if (added) done++;
  }
  return done;
}
