"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { startRefund, waiveCancellationFee } from "@/lib/services/refunds";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Refunds and the late-cancel fee waiver on the admin booking page (P7-T08; 05 §6.4, 06 §7). The
 * services check the permission and the booking's city again, reserve the amount and audit.
 */

export type RefundActionResult = { ok: true; status: "pending" | "processed" } | { ok: false; code: ErrorCode | "generic" };
export type WaiveActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

function failure(name: string, error: unknown): { ok: false; code: ErrorCode | "generic" } {
  if (isAppError(error)) return { ok: false, code: error.code };
  console.error(`[admin-refunds] ${name}`, error instanceof Error ? error.message : error);
  return { ok: false, code: "generic" };
}

export const startRefundAction = adminAction("payment.refund", async (actor, input: unknown): Promise<RefundActionResult> => {
  try {
    const { status } = await startRefund(actor, input);
    refresh();
    return { ok: true, status };
  } catch (error) {
    // A refused refund is saved as failed: the page shows it.
    refresh();
    return failure("refund", error);
  }
});

export const waiveFeeAction = adminAction("payment.refund", async (actor, bookingId: unknown, reason: unknown): Promise<WaiveActionResult> => {
  try {
    await waiveCancellationFee(actor, { bookingId, reason });
  } catch (error) {
    return failure("waive", error);
  }
  refresh();
  return { ok: true };
});
