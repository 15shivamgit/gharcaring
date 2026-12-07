"use server";

import { adminAction } from "@/lib/auth/admin-action";
import { revealBookingCustomerPhone } from "@/lib/services/pii";
import { isAppError, type ErrorCode } from "@/lib/errors";

export type RevealResult = { ok: true; value: string } | { ok: false; code: ErrorCode | "generic" };

/** "Show" on a booking's masked customer phone (09 §2); logged as `pii.reveal`. */
export const revealBookingPhoneAction = adminAction("booking.view", async (actor, bookingId: unknown): Promise<RevealResult> => {
  try {
    return { ok: true, value: await revealBookingCustomerPhone(actor, typeof bookingId === "string" ? bookingId : "") };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-pii]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});
