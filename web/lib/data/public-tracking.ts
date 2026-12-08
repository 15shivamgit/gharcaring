import "server-only";
import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { bookingLiveLocation, bookings, profiles } from "@/lib/db/schema";
import { countTry, giveBackTry } from "@/lib/services/rate-limit";
import { AppError } from "@/lib/errors";
import { indianMobile } from "@/lib/validation/booking";
import { firstName, normalizeBookingCode, publicEta, TRACK_MAX_FAILURES, TRACK_WINDOW_MS, type PublicTracking } from "@/lib/tracking/public";

/*
 * Public "Track booking" (P6-T11, FR-C-27, 08 §1): no session — the booking ID and the phone
 * number it was booked with must both match. A wrong pair gets one generic NOT_FOUND (it never
 * says whether the ID exists). Wrong tries are limited to 5 per 15 min per IP and per booking ID,
 * counted in MySQL (`rate_limit`, keys `track:ip:…` / `track:code:…`), so a restart or a second
 * Node process doesn't reset them.
 */

const customer = alias(profiles, "track_customer");
const technician = alias(profiles, "track_technician");

export type TrackInput = { code: string; phone: string };

/**
 * The booking's public status for the right booking ID + phone number.
 * VALIDATION: not an ID / phone at all (not counted) · RATE_LIMITED: too many wrong tries ·
 * NOT_FOUND: the pair doesn't match a booking.
 */
export async function trackBooking(input: TrackInput, { ip, now = new Date() }: { ip: string; now?: Date }): Promise<PublicTracking> {
  const code = normalizeBookingCode(input.code);
  const phone = indianMobile.safeParse(input.phone);
  if (!code) throw new AppError("VALIDATION", "code");
  if (!phone.success) throw new AppError("VALIDATION", "phone");

  const keys = [`track:ip:${ip.slice(0, 64)}`, `track:code:${code}`];
  const tryAt = { now: now.getTime(), windowMs: TRACK_WINDOW_MS };
  const counts = [await countTry(keys[0]!, tryAt), await countTry(keys[1]!, tryAt)];
  if (counts.some((n) => n > TRACK_MAX_FAILURES)) throw new AppError("RATE_LIMITED");

  const [b] = await requireDb()
    .select({
      code: bookings.code,
      status: bookings.status,
      date: bookings.scheduledDate,
      slot: bookings.timeSlot,
      lat: bookings.lat,
      lng: bookings.lng,
      customerPhone: customer.phone,
      technicianName: technician.fullName,
      liveLat: bookingLiveLocation.lat,
      liveLng: bookingLiveLocation.lng,
      liveAt: bookingLiveLocation.updatedAt,
    })
    .from(bookings)
    .innerJoin(customer, eq(customer.id, bookings.customerId))
    .leftJoin(technician, eq(technician.id, bookings.mechanicId))
    .leftJoin(bookingLiveLocation, eq(bookingLiveLocation.bookingId, bookings.id))
    .where(eq(bookings.code, code))
    .limit(1);
  if (!b || b.customerPhone !== phone.data) throw new AppError("NOT_FOUND");

  for (const key of keys) await giveBackTry(key);
  return {
    code: b.code,
    status: b.status,
    date: b.date,
    slot: b.slot,
    technician: firstName(b.technicianName),
    eta: publicEta({
      status: b.status,
      home: b.lat !== null && b.lng !== null ? { lat: b.lat, lng: b.lng } : null,
      position: b.liveLat !== null && b.liveLng !== null ? { lat: b.liveLat, lng: b.liveLng } : null,
      positionAt: b.liveAt,
      now,
    }),
  };
}
