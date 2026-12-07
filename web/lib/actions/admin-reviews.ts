"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { setReviewHidden } from "@/lib/services/reviews";
import { isAppError } from "@/lib/errors";
import type { ReviewActionResult } from "@/lib/actions/reviews";

/** Staff: hide (optional reason) or show a review; the page refreshes with the new rating (P6-T07). */
export const setReviewHiddenAction = adminAction(
  "quality.reviews_moderate",
  async (actor, bookingId: unknown, hidden: unknown, reason?: unknown): Promise<ReviewActionResult> => {
    try {
      await setReviewHidden(actor, typeof bookingId === "string" ? bookingId : "", hidden, typeof reason === "string" ? reason : null);
    } catch (error) {
      if (isAppError(error)) return { ok: false, code: error.code };
      console.error("[reviews] moderation failed", error);
      return { ok: false, code: "VALIDATION" };
    }
    refresh();
    return { ok: true };
  },
);
