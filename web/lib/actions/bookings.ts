"use server";

import { getSession } from "@/lib/auth/session";
import { createBooking } from "@/lib/services/bookings";
import { addProblemPhotos } from "@/lib/services/booking-photos";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { MAX_BOOKING_PHOTOS } from "@/lib/files/limits";

/*
 * Booking wizard confirm (P2-T06). One request: createBooking, then the problem photos.
 * A repeated request (double tap, retry, offline replay) carries the same clientRequestId, so
 * createBooking returns the first booking and the photos are not saved twice.
 */

export type ConfirmBookingResult =
  | { ok: true; id: string; code: string; photosSaved: number; photosFailed: boolean }
  | { ok: false; code: ErrorCode };

export async function confirmBookingAction(formData: FormData): Promise<ConfirmBookingResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };

  const text = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" ? v : "";
  };

  let booking: { id: string; code: string; duplicate: boolean };
  try {
    booking = await createBooking(session.actor, {
      categoryId: text("categoryId"),
      addressId: text("addressId"),
      scheduledDate: text("scheduledDate"),
      timeSlot: text("timeSlot") as never, // validated by zod inside createBooking
      issueTags: formData.getAll("issueTags").filter((v): v is string => typeof v === "string"),
      issueNote: text("issueNote"),
      clientRequestId: text("clientRequestId") || null,
    });
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[booking] confirm failed", error);
    return { ok: false, code: "VALIDATION" };
  }

  // Photos are a bonus: a failure here never undoes the booking.
  let photosSaved = 0;
  let photosFailed = false;
  if (!booking.duplicate) {
    const photos = formData.getAll("photos").filter((v): v is File => v instanceof File && v.size > 0).slice(0, MAX_BOOKING_PHOTOS);
    if (photos.length > 0) {
      try {
        const bytes = await Promise.all(photos.map(async (p) => new Uint8Array(await p.arrayBuffer())));
        photosSaved = await addProblemPhotos(session.actor, booking.id, bytes);
      } catch (error) {
        photosFailed = true;
        console.error("[booking] photos failed", isAppError(error) ? error.code : error);
      }
    }
  }

  return { ok: true, id: booking.id, code: booking.code, photosSaved, photosFailed };
}
