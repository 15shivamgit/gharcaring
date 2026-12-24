import "server-only";
import { readRazorpayConfig, type PaymentsMode } from "./config";
import { createRazorpay } from "./razorpay";
import type { CheckoutResult } from "./signature";

/*
 * The payments provider (P7-T01, 05 §6.1, ADR-010). Today only Razorpay; the booking code talks
 * to this interface, so tests (and a later provider) can swap it. Amounts are integer paise
 * (ADR-012) and always come from the database, never from the client.
 */

export type PaymentsResult<T> = { ok: true; value: T } | { ok: false; error: string };
export type Order = { orderId: string; amountPaise: number; currency: "INR" };
export type RefundStatus = "pending" | "processed" | "failed";
export type Refund = { refundId: string; amountPaise: number; status: RefundStatus };
export type Notes = Record<string, string>;
export type OrderRefKey = "booking_id" | "customer_plan_id";

export interface PaymentsProvider {
  readonly name: "razorpay";
  readonly mode: PaymentsMode;
  /** Public key id for Checkout in the browser. */
  readonly keyId: string;
  /** A webhook secret is set, so webhooks can be checked (P7-T03). */
  readonly webhooksOn: boolean;
  /**
   * An order for a booking — or, with `refKey: "customer_plan_id"`, for an AMC plan purchase
   * (P9-T08), whose id then goes in `bookingId`. The id is the receipt and a note under `refKey`.
   */
  createOrder(input: { bookingId: string; amountPaise: number; notes?: Notes; refKey?: OrderRefKey }): Promise<PaymentsResult<Order>>;
  verifyPayment(input: CheckoutResult): boolean;
  verifyWebhook(rawBody: string | Uint8Array, signature: unknown): boolean;
  refund(input: { paymentId: string; amountPaise: number; notes?: Notes }): Promise<PaymentsResult<Refund>>;
}

/** The configured provider, or null when online payments are off (no or unusable keys). */
export function getPaymentsProvider(env: Record<string, string | undefined> = process.env): PaymentsProvider | null {
  const config = readRazorpayConfig(env);
  return config ? createRazorpay(config) : null;
}
