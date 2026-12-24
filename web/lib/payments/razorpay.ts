import "server-only";
import type { RazorpayConfig } from "./config";
import type { Notes, Order, PaymentsProvider, PaymentsResult, Refund, RefundStatus } from "./provider";
import { verifyPaymentSignature, verifyWebhookSignature } from "./signature";

/*
 * Razorpay over its REST API (P7-T01, 05 §6.1), no SDK:
 *   POST /v1/orders                 { amount, currency: "INR", receipt, notes } → { id: "order_…", amount, currency }
 *   POST /v1/payments/{id}/refund   { amount, speed: "normal", notes }          → { id: "rfnd_…", amount, status }
 * HTTP Basic auth with the key id and secret. Calls time out after 15 s, never throw, and never
 * log keys, notes or the answer's personal details.
 */

export { RAZORPAY_API } from "./config";
export const RAZORPAY_TIMEOUT_MS = 15_000;
/** ₹1 (Razorpay's minimum) to ₹5,00,000: far above any repair bill, so a wrong amount stops here. */
export const MIN_ORDER_PAISE = 100;
export const MAX_ORDER_PAISE = 50_000_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_ID = /^pay_[A-Za-z0-9]{8,32}$/;
const ORDER_ID = /^order_[A-Za-z0-9]{8,32}$/;
const REFUND_ID = /^rfnd_[A-Za-z0-9]{8,32}$/;
const REFUND_STATUSES: readonly RefundStatus[] = ["pending", "processed", "failed"];

const validAmount = (paise: number) => Number.isInteger(paise) && paise >= MIN_ORDER_PAISE && paise <= MAX_ORDER_PAISE;

/** Razorpay allows 15 notes of up to 256 characters. */
function cleanNotes(notes: Notes = {}, max = 15): Notes {
  return Object.fromEntries(
    Object.entries(notes)
      .slice(0, max)
      .map(([k, v]) => [k.slice(0, 40), String(v).slice(0, 256)]),
  );
}

export function createRazorpay(config: RazorpayConfig, { fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): PaymentsProvider {
  const auth = `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`;

  async function post(path: string, body: unknown): Promise<PaymentsResult<Record<string, unknown>>> {
    let response: Response;
    try {
      response = await fetchImpl(`${config.apiBase}${path}`, {
        method: "POST",
        headers: { authorization: auth, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(RAZORPAY_TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (error) {
      // AbortSignal.timeout rejects with a DOMException named TimeoutError (not an Error everywhere).
      return { ok: false, error: (error as { name?: unknown } | null)?.name === "TimeoutError" ? "timeout" : "network" };
    }
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) return { ok: false, error: `http_${response.status}` };
    return json && typeof json === "object" ? { ok: true, value: json } : { ok: false, error: "bad_response" };
  }

  return {
    name: "razorpay",
    mode: config.mode,
    keyId: config.keyId,
    webhooksOn: config.webhookSecret !== null,

    async createOrder({ bookingId, amountPaise, notes, refKey = "booking_id" }): Promise<PaymentsResult<Order>> {
      if (!UUID.test(bookingId)) return { ok: false, error: "invalid_booking" };
      if (!validAmount(amountPaise)) return { ok: false, error: "invalid_amount" };
      const result = await post("/orders", { amount: amountPaise, currency: "INR", receipt: bookingId, notes: { ...cleanNotes(notes, 14), [refKey]: bookingId } });
      if (!result.ok) return result;
      const { id, amount, currency } = result.value;
      // The order must be exactly what we asked for.
      if (typeof id !== "string" || !ORDER_ID.test(id) || amount !== amountPaise || currency !== "INR") return { ok: false, error: "bad_response" };
      return { ok: true, value: { orderId: id, amountPaise, currency: "INR" } };
    },

    verifyPayment(input) {
      return ORDER_ID.test(input.orderId) && PAYMENT_ID.test(input.paymentId) && verifyPaymentSignature(input, config.keySecret);
    },

    verifyWebhook(rawBody, signature) {
      return verifyWebhookSignature(rawBody, signature, config.webhookSecret);
    },

    async refund({ paymentId, amountPaise, notes }): Promise<PaymentsResult<Refund>> {
      if (!PAYMENT_ID.test(paymentId)) return { ok: false, error: "invalid_payment" };
      if (!validAmount(amountPaise)) return { ok: false, error: "invalid_amount" };
      const result = await post(`/payments/${paymentId}/refund`, { amount: amountPaise, speed: "normal", notes: cleanNotes(notes) });
      if (!result.ok) return result;
      const { id, amount, status } = result.value;
      if (typeof id !== "string" || !REFUND_ID.test(id) || amount !== amountPaise || !REFUND_STATUSES.includes(status as RefundStatus)) {
        return { ok: false, error: "bad_response" };
      }
      return { ok: true, value: { refundId: id, amountPaise, status: status as RefundStatus } };
    },
  };
}
