"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { cancelBooking } from "@/lib/services/bookings";
import { addBookingNote, adminAssign, adminUnassign } from "@/lib/services/admin-bookings";
import { resendBookingSms } from "@/lib/services/sms";
import { adminOffer } from "@/lib/services/dispatch";
import { reviewWarrantyRevisit } from "@/lib/services/warranty";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import { findCallerByPhone, type CallerLookup } from "@/lib/data/admin-customers";
import { indianMobile, type AdminCreateBookingInput } from "@/lib/validation/booking";

/*
 * Staff booking actions (P2-T10). adminAction checks the permission (AC-T01); the services check
 * it again with the booking's city, plus every rule. These only turn the result into `{ ok }` /
 * `{ ok: false, code }` and refresh the page on success.
 */

export type AdminActionResult = { ok: true } | { ok: false; code: ErrorCode };

async function run(work: () => Promise<unknown>): Promise<AdminActionResult> {
  try {
    await work();
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] booking action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
  refresh();
  return { ok: true };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export const adminAssignAction = adminAction("booking.assign", (actor, bookingId: unknown, mechanicId: unknown, overrideReason: unknown) =>
  run(() => adminAssign(actor, str(bookingId), { mechanicId: str(mechanicId), overrideReason: str(overrideReason) || null })),
);

export const adminUnassignAction = adminAction("booking.assign", (actor, bookingId: unknown, reason: unknown) =>
  run(() => adminUnassign(actor, str(bookingId), str(reason) || null)),
);

export const adminCancelAction = adminAction("booking.cancel", (actor, bookingId: unknown, reason: unknown) =>
  run(() => cancelBooking(actor, str(bookingId), str(reason) || null)),
);

export const adminNoteAction = adminAction("booking.assign", (actor, bookingId: unknown, text: unknown) => run(() => addBookingNote(actor, str(bookingId), str(text))));

/** "Offer" from the dispatch queue (AC-T04): a job offer to the technician staff picked. */
export const adminOfferAction = adminAction("booking.assign", (actor, bookingId: unknown, mechanicId: unknown) =>
  run(() => adminOffer(actor, bookingId, mechanicId)),
);

/** "Send SMS again" (P6-T10). */
export const adminResendSmsAction = adminAction("booking.assign", (actor, bookingId: unknown, template: unknown) =>
  run(() => resendBookingSms(actor, str(bookingId), str(template))),
);

/** Approve or reject a warranty re-visit (P8-T13, 06 §12); a rejection needs a reason. */
export const adminReviewRevisitAction = adminAction("booking.assign", (actor, bookingId: unknown, approve: unknown, reason: unknown) =>
  run(() => reviewWarrantyRevisit(actor, str(bookingId), approve, typeof reason === "string" ? reason : null)),
);

/* ─── Assisted booking (P2-T14) ───────────────────────────────────────────────────────────── */

export type LookupCallerResult = { ok: true; caller: CallerLookup } | { ok: false; code: ErrorCode };

/** Step 1 of /admin/bookings/new: who is this number? */
export const lookupCallerAction = adminAction("booking.create_assisted", async (actor, phone: unknown): Promise<LookupCallerResult> => {
  const parsed = indianMobile.safeParse(str(phone));
  if (!parsed.success) return { ok: false, code: "VALIDATION" };
  return { ok: true, caller: await findCallerByPhone(actor, parsed.data) };
});

export type AssistedBookingResult = { ok: true; id: string; code: string; newCustomer: boolean } | { ok: false; code: ErrorCode };

export const createAssistedBookingAction = adminAction("booking.create_assisted", async (actor, input: unknown): Promise<AssistedBookingResult> => {
  try {
    const booking = await adminCreateBooking(actor, input as AdminCreateBookingInput);
    return { ok: true, id: booking.id, code: booking.code, newCustomer: booking.newCustomer };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] assisted booking failed", error);
    return { ok: false, code: "VALIDATION" };
  }
});
