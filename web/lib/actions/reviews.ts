"use server";

import { refresh } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { isAdmin } from "@/lib/auth/actor";
import { setReviewHidden, submitReview } from "@/lib/services/reviews";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Rating actions (P6-T07, 06 §14). The services check who may do what, the 30-day window, the
 * input and "only once" again; these only turn their errors into codes for the screens.
 */

export type ReviewActionResult = { ok: true } | { ok: false; code: ErrorCode };

function failed(error: unknown, what: string): ReviewActionResult {
  if (isAppError(error)) return { ok: false, code: error.code };
  console.error(`[reviews] ${what} failed`, error);
  return { ok: false, code: "VALIDATION" };
}

/** The customer's rating; the screen then opens the booking with "Thank you". */
export async function submitReviewAction(bookingId: unknown, input: unknown): Promise<ReviewActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await submitReview(session.actor, typeof bookingId === "string" ? bookingId : "", input as never); // validated by zod in the service
    return { ok: true };
  } catch (error) {
    return failed(error, "submit");
  }
}

/** Staff: hide (optional reason) or show a review; the page refreshes with the new rating. */
export async function setReviewHiddenAction(bookingId: unknown, hidden: unknown, reason?: unknown): Promise<ReviewActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  if (!isAdmin(session.actor)) return { ok: false, code: "FORBIDDEN" };
  try {
    await setReviewHidden(session.actor, typeof bookingId === "string" ? bookingId : "", hidden, typeof reason === "string" ? reason : null);
  } catch (error) {
    return failed(error, "moderation");
  }
  refresh();
  return { ok: true };
}
