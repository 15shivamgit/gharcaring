import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingLiveLocation, bookings } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import { isAdmin, type Actor } from "@/lib/auth/actor";
import { isLiveStatus } from "@/lib/tracking/live";

/*
 * Reading the mechanic's live position for a booking (P5-T01, 07-module-live-tracking §4, §7;
 * 03-data-model §3a, §5). The access check runs on every poll, so it ends the moment the status
 * moves on — there is no channel to revoke.
 */

export type JourneyPosition = { lat: number; lng: number; heading: number | null; speedKmh: number | null; accuracyM: number | null };

/** `position` only while `on_the_way` / `arrived` (null before the first point arrives). */
export type JourneyLocation = { status: BookingStatus; position: JourneyPosition | null; updatedAt: string | null };

/**
 * The booking's customer, its assigned mechanic or staff; anyone else gets NOT_FOUND, the same as
 * for a missing booking, so booking ids can't be probed.
 */
export async function getJourneyLocation(actor: Actor, bookingId: string): Promise<JourneyLocation> {
  const [row] = await requireDb()
    .select({
      status: bookings.status,
      customerId: bookings.customerId,
      mechanicId: bookings.mechanicId,
      lat: bookingLiveLocation.lat,
      lng: bookingLiveLocation.lng,
      heading: bookingLiveLocation.heading,
      speedKmh: bookingLiveLocation.speedKmh,
      accuracyM: bookingLiveLocation.accuracyM,
      updatedAt: bookingLiveLocation.updatedAt,
    })
    .from(bookings)
    .leftJoin(bookingLiveLocation, eq(bookingLiveLocation.bookingId, bookings.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  const allowed = row && (row.customerId === actor.userId || row.mechanicId === actor.userId || isAdmin(actor));
  if (!row || !allowed) throw new AppError("NOT_FOUND");

  if (!isLiveStatus(row.status) || row.lat === null || row.lng === null || !row.updatedAt) {
    return { status: row.status, position: null, updatedAt: null };
  }
  return {
    status: row.status,
    position: { lat: row.lat, lng: row.lng, heading: row.heading, speedKmh: row.speedKmh, accuracyM: row.accuracyM },
    updatedAt: row.updatedAt.toISOString(),
  };
}
