"use server";

import { refresh } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { isAdmin, type Actor } from "@/lib/auth/actor";
import { cancelBooking } from "@/lib/services/bookings";
import { addBookingNote, adminAssign, adminUnassign } from "@/lib/services/admin-bookings";
import { resendBookingSms } from "@/lib/services/sms";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import { findCallerByPhone, type CallerLookup } from "@/lib/data/admin-customers";
import { indianMobile, type AdminCreateBookingInput } from "@/lib/validation/booking";

/*
 * Staff booking actions (P2-T10). The services re-check the role and every rule; these only turn
 * the result into `{ ok }` / `{ ok: false, code }` and refresh the page on success.
 */

export type AdminActionResult = { ok: true } | { ok: false; code: ErrorCode };

async function run(work: (actor: Actor) => Promise<unknown>): Promise<AdminActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  if (!isAdmin(session.actor)) return { ok: false, code: "FORBIDDEN" };
  try {
    await work(session.actor);
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] booking action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
  refresh();
  return { ok: true };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function adminAssignAction(bookingId: unknown, mechanicId: unknown, overrideReason: unknown) {
  return run((actor) => adminAssign(actor, str(bookingId), { mechanicId: str(mechanicId), overrideReason: str(overrideReason) || null }));
}

export async function adminUnassignAction(bookingId: unknown, reason: unknown) {
  return run((actor) => adminUnassign(actor, str(bookingId), str(reason) || null));
}

export async function adminCancelAction(bookingId: unknown, reason: unknown) {
  return run((actor) => cancelBooking(actor, str(bookingId), str(reason) || null));
}

export async function adminNoteAction(bookingId: unknown, text: unknown) {
  return run((actor) => addBookingNote(actor, str(bookingId), str(text)));
}

/** "Send SMS again" (P6-T10). */
export async function adminResendSmsAction(bookingId: unknown, template: unknown) {
  return run((actor) => resendBookingSms(actor, str(bookingId), str(template)));
}

/* ─── Assisted booking (P2-T14) ───────────────────────────────────────────────────────────── */

export type LookupCallerResult = { ok: true; caller: CallerLookup } | { ok: false; code: ErrorCode };

/** Step 1 of /admin/bookings/new: who is this number? */
export async function lookupCallerAction(phone: unknown): Promise<LookupCallerResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  if (!isAdmin(session.actor)) return { ok: false, code: "FORBIDDEN" };
  const parsed = indianMobile.safeParse(str(phone));
  if (!parsed.success) return { ok: false, code: "VALIDATION" };
  return { ok: true, caller: await findCallerByPhone(session.actor, parsed.data) };
}

export type AssistedBookingResult = { ok: true; id: string; code: string; newCustomer: boolean } | { ok: false; code: ErrorCode };

export async function createAssistedBookingAction(input: unknown): Promise<AssistedBookingResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  if (!isAdmin(session.actor)) return { ok: false, code: "FORBIDDEN" };
  try {
    const booking = await adminCreateBooking(session.actor, input as AdminCreateBookingInput);
    return { ok: true, id: booking.id, code: booking.code, newCustomer: booking.newCustomer };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] assisted booking failed", error);
    return { ok: false, code: "VALIDATION" };
  }
}
