"use server";

import { refresh } from "next/cache";
import { getActiveSession } from "@/lib/auth/session";
import { cancelBooking, createBooking, rescheduleBooking } from "@/lib/services/bookings";
import { respondEstimate } from "@/lib/services/jobs";
import { respondScrapOffer } from "@/lib/services/scrap";
import { checkCoupon } from "@/lib/services/coupons";
import { addProblemPhotos } from "@/lib/services/booking-photos";
import { requestWarrantyRevisit } from "@/lib/services/warranty";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { MAX_BOOKING_PHOTOS } from "@/lib/files/limits";
import { cancelReasonText } from "@/lib/bookings/cancel-reasons";

/*
 * Booking wizard confirm (P2-T06). One request: createBooking, then the problem photos.
 * A repeated request (double tap, retry, offline replay) carries the same clientRequestId, so
 * createBooking returns the first booking and the photos are not saved twice.
 */

export type ConfirmBookingResult =
  | { ok: true; id: string; code: string; photosSaved: number; photosFailed: boolean }
  | { ok: false; code: ErrorCode };

export async function confirmBookingAction(formData: FormData): Promise<ConfirmBookingResult> {
  const session = await getActiveSession();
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
      couponCode: text("couponCode") || null,
      customerPlanId: text("customerPlanId") || null,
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

// ── Free warranty re-visit (P8-T13, 06 §12) ──────────────────────────────────

export type RevisitRequestResult = { ok: true; id: string; code: string; photosFailed: boolean } | { ok: false; code: ErrorCode };

/** The re-visit request: the booking first, then its optional photos (a failure never undoes it). */
export async function requestRevisitAction(formData: FormData): Promise<RevisitRequestResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  const text = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" ? v : "";
  };

  let booking: { id: string; code: string };
  try {
    booking = await requestWarrantyRevisit(session.actor, text("bookingId"), {
      issueNote: text("issueNote"),
      scheduledDate: text("scheduledDate"),
      timeSlot: text("timeSlot") as never, // validated by zod inside the service
    });
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[booking] re-visit request failed", error);
    return { ok: false, code: "VALIDATION" };
  }

  let photosFailed = false;
  const photos = formData.getAll("photos").filter((v): v is File => v instanceof File && v.size > 0).slice(0, MAX_BOOKING_PHOTOS);
  if (photos.length > 0) {
    try {
      await addProblemPhotos(session.actor, booking.id, await Promise.all(photos.map(async (p) => new Uint8Array(await p.arrayBuffer()))));
    } catch (error) {
      photosFailed = true;
      console.error("[booking] re-visit photos failed", isAppError(error) ? error.code : error);
    }
  }
  return { ok: true, id: booking.id, code: booking.code, photosFailed };
}

// ── Booking detail actions (P2-T07) ──────────────────────────────────────────

export type BookingActionResult = { ok: true } | { ok: false; code: ErrorCode };

/** Runs a booking service for the signed-in customer and refreshes the page on success. */
async function run(work: (actor: NonNullable<Awaited<ReturnType<typeof getActiveSession>>>["actor"]) => Promise<unknown>): Promise<BookingActionResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await work(session.actor);
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[booking] action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
  refresh();
  return { ok: true };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Customer cancels their booking; the fee (if any) was shown in the confirm dialog. `reason` is a CANCEL_REASONS key. */
export async function cancelBookingAction(id: unknown, reason: unknown): Promise<BookingActionResult> {
  return run((actor) => cancelBooking(actor, str(id), cancelReasonText(reason)));
}

/** Customer moves the visit to another date/slot (pending/assigned only). */
export async function rescheduleBookingAction(id: unknown, scheduledDate: unknown, timeSlot: unknown): Promise<BookingActionResult> {
  return run((actor) => rescheduleBooking(actor, str(id), { scheduledDate: str(scheduledDate), timeSlot: str(timeSlot) as never }));
}

/** Customer approves or rejects the technician's estimate (P3-T09); `reason` only matters for a reject. */
export async function respondEstimateAction(estimateId: unknown, approve: unknown, reason: unknown): Promise<BookingActionResult> {
  return run((actor) => respondEstimate(actor, str(estimateId), approve, typeof reason === "string" ? reason : null));
}

/** Customer accepts or declines the partner's scrap offer (P8-T18, 06 §16). */
export async function respondScrapOfferAction(offerId: unknown, accept: unknown, reason: unknown): Promise<BookingActionResult> {
  return run((actor) => respondScrapOffer(actor, str(offerId), accept, typeof reason === "string" ? reason : null));
}

export type CheckCouponResult = { ok: true; code: string; discountPaise: number } | { ok: false; code: ErrorCode };

/** The wizard's Apply (P9-T01, 06 §17.1): what the code takes off the visit fee, or why it can't be used. */
export async function checkCouponAction(code: unknown, categoryId: unknown): Promise<CheckCouponResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    const checked = await checkCoupon(session.actor, code, categoryId);
    return { ok: true, code: checked.code, discountPaise: checked.discountPaise };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[booking] coupon check failed", error);
    return { ok: false, code: "VALIDATION" };
  }
}

