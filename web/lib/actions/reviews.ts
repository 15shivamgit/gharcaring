"use server";

import { getActiveSession } from "@/lib/auth/session";
import { submitReview } from "@/lib/services/reviews";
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
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await submitReview(session.actor, typeof bookingId === "string" ? bookingId : "", input as never); // validated by zod in the service
    return { ok: true };
  } catch (error) {
    return failed(error, "submit");
  }
}

