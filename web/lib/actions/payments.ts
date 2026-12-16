"use server";

import { refresh } from "next/cache";
import { getActiveSession } from "@/lib/auth/session";
import type { Actor } from "@/lib/auth/actor";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { confirmOnlinePayment, startOnlinePayment, type CheckoutStart, type ConfirmedPayment } from "@/lib/services/online-payments";

/*
 * Pay online on the customer's booking (P7-T02, 05 §6.2). Every rule lives in
 * lib/services/online-payments.ts; these attach the session and map errors to codes. The browser
 * sends the booking id (and later Checkout's result), never an amount.
 */

export type PayActionResult<T> = { ok: true; data: T } | { ok: false; code: ErrorCode | "generic" };

async function run<T>(name: string, work: (actor: Actor) => Promise<T>): Promise<PayActionResult<T>> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    return { ok: true, data: await work(session.actor) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error(`[payments] ${name} failed`, error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function startOnlinePaymentAction(bookingId: unknown): Promise<PayActionResult<CheckoutStart>> {
  return run("start", (actor) => startOnlinePayment(actor, str(bookingId)));
}

/** Checkout's answer: `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`. */
export async function confirmOnlinePaymentAction(bookingId: unknown, checkout: unknown): Promise<PayActionResult<ConfirmedPayment>> {
  const c = (checkout && typeof checkout === "object" ? checkout : {}) as Record<string, unknown>;
  const result = await run("confirm", (actor) =>
    confirmOnlinePayment(actor, str(bookingId), { orderId: c.razorpay_order_id, paymentId: c.razorpay_payment_id, signature: c.razorpay_signature }),
  );
  if (result.ok) refresh();
  return result;
}
