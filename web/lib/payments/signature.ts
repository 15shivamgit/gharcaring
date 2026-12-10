import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * Razorpay signatures (P7-T01, 05 §6.1): HMAC-SHA256 as lowercase hex.
 *   Checkout success → HMAC(key secret, "<order_id>|<payment_id>")
 *   Webhook          → HMAC(webhook secret, <raw request body>)  (the exact bytes received)
 * Compared in constant time; anything that isn't a 64-character hex string is simply false.
 */

const HEX_SHA256 = /^[0-9a-f]{64}$/;

export function hmacSha256Hex(secret: string, message: string | Uint8Array): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

/** True when `given` is the expected hex digest (constant time; case-insensitive hex). */
export function sameDigest(expected: string, given: unknown): boolean {
  if (typeof given !== "string") return false;
  const candidate = given.trim().toLowerCase();
  if (!HEX_SHA256.test(candidate)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(candidate, "hex"));
}

export type CheckoutResult = { orderId: string; paymentId: string; signature: string };

export function verifyPaymentSignature({ orderId, paymentId, signature }: CheckoutResult, keySecret: string): boolean {
  if (!orderId || !paymentId || !keySecret) return false;
  return sameDigest(hmacSha256Hex(keySecret, `${orderId}|${paymentId}`), signature);
}

export function verifyWebhookSignature(rawBody: string | Uint8Array, signature: unknown, webhookSecret: string | null): boolean {
  if (!webhookSecret || rawBody.length === 0) return false;
  return sameDigest(hmacSha256Hex(webhookSecret, rawBody), signature);
}
