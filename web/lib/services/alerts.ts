import "server-only";
import { and, eq, notExists, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings } from "@/lib/db/schema";
import { attentionReason, hasOpenOffer, needsStaff } from "@/lib/bookings/attention";
import { getSetting } from "@/lib/data/settings";
import { notifyBookingEvent } from "./notify";

/*
 * Staff alerts (P4-T10, 03 §7 `unassigned_alert`). The cron marks each booking that needs staff
 * once, with a staff-only `unassigned_alert` event (it shows in the booking timeline and the
 * dashboard activity) and notifies every admin (`booking_needs_staff`, 06 §13). The dashboard
 * itself lists these bookings live, whether or not the job has run.
 */

const BATCH = 200;

const alertedAlready = () =>
  requireDb()
    .select({ one: sql`1` })
    .from(bookingEvents)
    .where(and(eq(bookingEvents.bookingId, bookings.id), eq(bookingEvents.event, "unassigned_alert")));

export async function alertUnassignedBookings({ now = new Date() }: { now?: Date } = {}): Promise<{ alerted: number }> {
  const db = requireDb();
  const [maxAttempts, autoDispatch] = await Promise.all([getSetting("max_dispatch_attempts"), getSetting("auto_dispatch_enabled")]);
  const rows = await db
    .select({ id: bookings.id, lat: bookings.lat, dispatchAttempts: bookings.dispatchAttempts, createdAt: bookings.createdAt, hasOpenOffer: hasOpenOffer() })
    .from(bookings)
    .where(and(needsStaff(now, maxAttempts), notExists(alertedAlready())))
    .orderBy(bookings.createdAt)
    .limit(BATCH);

  let alerted = 0;
  for (const row of rows) {
    // The booking row lock makes two runs at once alert only once.
    const added = await withTxRetry(() =>
      db.transaction(async (tx) => {
        await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, row.id)).for("update");
        const [already] = await tx
          .select({ id: bookingEvents.id })
          .from(bookingEvents)
          .where(and(eq(bookingEvents.bookingId, row.id), eq(bookingEvents.event, "unassigned_alert")))
          .limit(1);
        if (already) return false;
        const payload = { reason: attentionReason(row, maxAttempts, autoDispatch), minutesWaiting: Math.floor((now.getTime() - row.createdAt.getTime()) / 60_000) };
        await tx.insert(bookingEvents).values({ bookingId: row.id, actorType: "system", event: "unassigned_alert", payload, createdAt: now });
        await notifyBookingEvent(tx, { bookingId: row.id, event: "unassigned_alert", actor: "system", payload, now });
        return true;
      }),
    );
    if (added) alerted++;
  }
  return { alerted };
}
