import "server-only";
import { eq, inArray, notInArray } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { bookingLiveLocation, bookingRoutes, bookings } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { isLiveStatus, LIVE_MAX_ACCURACY_M, LIVE_MIN_GAP_MS, LIVE_STATUSES } from "@/lib/tracking/live";
import { journeyLocationInput } from "@/lib/validation/location";
import { updateMechanicLocation } from "./locations";

/*
 * Live location while the mechanic travels to a booking (P5-T01, 07-module-live-tracking §2, §3,
 * §7; 03-data-model `booking_live_location`). Only the latest point is kept; `verifyStartOtp` and
 * `cancelBooking` delete it in their own transaction, and `purgeLiveLocations` (daily cron) is
 * the safety net.
 */

/** `status` lets the app stop sending once the booking has moved on. */
export type JourneyShareResult = { saved: boolean; status: BookingStatus };

/**
 * The assigned mechanic's latest fix for their booking, while it is `on_the_way` / `arrived`.
 * FORBIDDEN for non-mechanics; NOT_FOUND for a booking that isn't theirs (or doesn't exist);
 * VALIDATION for a bad body. Any other status, a fix worse than 100 m, or one within 5 s of the
 * saved point → `{ saved: false }`. A saved fix also refreshes their last-known location.
 */
export async function shareJourneyLocation(actor: Actor, bookingId: string, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<JourneyShareResult> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const parsed = journeyLocationInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message);
  const fix = parsed.data;

  const result = await withTxRetry(() =>
    requireDb().transaction(async (tx): Promise<JourneyShareResult> => {
      // verifyStartOtp / cancelBooking lock the booking too, so they wait for this post (and it for
      // them) — a point can't be written back after they deleted it. Not FOR SHARE: MariaDB
      // (Hostinger) doesn't know it.
      const [booking] = await tx
        .select({ status: bookings.status, mechanicId: bookings.mechanicId })
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .for("update");
      if (!booking || booking.mechanicId !== actor.userId) throw new AppError("NOT_FOUND");
      const status = booking.status;
      if (!isLiveStatus(status)) return { saved: false, status };
      if (fix.accuracy !== null && fix.accuracy > LIVE_MAX_ACCURACY_M) return { saved: false, status };

      const [last] = await tx.select({ updatedAt: bookingLiveLocation.updatedAt }).from(bookingLiveLocation).where(eq(bookingLiveLocation.bookingId, bookingId));
      if (last && now.getTime() - last.updatedAt.getTime() < LIVE_MIN_GAP_MS) return { saved: false, status };

      const row = { lat: fix.lat, lng: fix.lng, heading: fix.heading, speedKmh: fix.speed, accuracyM: fix.accuracy, updatedAt: now };
      await tx
        .insert(bookingLiveLocation)
        .values({ bookingId, ...row })
        .onDuplicateKeyUpdate({ set: row });
      return { saved: true, status };
    }),
  );

  if (result.saved) {
    // The journey keeps the last-known position fresh too (its own 30 s and online rules); a
    // failure there must not fail the live point that was just saved.
    await updateMechanicLocation(actor, { lat: fix.lat, lng: fix.lng, heading: fix.heading, accuracy: fix.accuracy }, { now }).catch((error: unknown) => {
      console.error("[tracking] last-known update failed", error instanceof Error ? error.message : error);
    });
  }
  return result;
}

/**
 * Cron `purge-location-data` (daily, 03-data-model §7): deletes live points of bookings that are
 * no longer `on_the_way` / `arrived`. The services delete them already; this is the safety net.
 */
export async function purgeLiveLocations(): Promise<{ purged: number }> {
  const db = requireDb();
  const ended = () => db.select({ id: bookings.id }).from(bookings).where(notInArray(bookings.status, [...LIVE_STATUSES]));
  const [deleted] = await db.delete(bookingLiveLocation).where(inArray(bookingLiveLocation.bookingId, ended()));
  // The trip's Directions cache goes with it (P5-T04, 03 `booking_routes`).
  await db.delete(bookingRoutes).where(inArray(bookingRoutes.bookingId, ended()));
  return { purged: deleted.affectedRows };
}
