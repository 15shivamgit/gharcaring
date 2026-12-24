"use server";

import { refresh } from "next/cache";
import { getActiveSession } from "@/lib/auth/session";
import type { Actor } from "@/lib/auth/actor";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { confirmPlanPurchase, startPlanPurchase, type ConfirmedPlan, type PlanCheckoutStart } from "@/lib/services/plan-purchases";

/*
 * Buying an AMC plan online (P9-T08, 06 §18.2). Every rule lives in lib/services/plan-purchases.ts;
 * these attach the session and map errors to codes. The browser sends ids, never an amount.
 */

export type PlanActionResult<T> = { ok: true; data: T } | { ok: false; code: ErrorCode | "generic" };

async function run<T>(name: string, work: (actor: Actor) => Promise<T>): Promise<PlanActionResult<T>> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    return { ok: true, data: await work(session.actor) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error(`[plans] ${name} failed`, error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function startPlanPurchaseAction(planId: unknown, addressId: unknown): Promise<PlanActionResult<PlanCheckoutStart>> {
  return run("start", (actor) => startPlanPurchase(actor, { planId, addressId }));
}

/** Checkout's answer: `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`. */
export async function confirmPlanPurchaseAction(customerPlanId: unknown, checkout: unknown): Promise<PlanActionResult<ConfirmedPlan>> {
  const c = (checkout && typeof checkout === "object" ? checkout : {}) as Record<string, unknown>;
  const result = await run("confirm", (actor) =>
    confirmPlanPurchase(actor, str(customerPlanId), { orderId: c.razorpay_order_id, paymentId: c.razorpay_payment_id, signature: c.razorpay_signature }),
  );
  if (result.ok) refresh();
  return result;
}
