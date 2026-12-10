import { describe, expect, it } from "vitest";
import { hmacSha256Hex, sameDigest, verifyPaymentSignature, verifyWebhookSignature } from "./signature";

// P7-T01 (05 §6.1): Razorpay signature checks against Razorpay's own published test vectors.
// Sources: razorpay-node test/utils/razorpay-utils.spec.js ("Payment Verfication", webhook test)
// and razorpay-python tests/test_client_utility.py (test_verify_payment_signature, client secret
// "key_secret" from tests/helpers.py).

const NODE_SECRET = "EnLs21M47BllR3X8PSFtjtbd";
const NODE_PAYMENT = { orderId: "order_IEIaMR65cu6nz3", paymentId: "pay_IH4NVgf4Dreq1l", signature: "0d4e745a1838664ad6c9c9902212a32d627d68e917290b0ad5f08ff4561bc50f" };
const PYTHON_PAYMENT = { orderId: "fake_order_id", paymentId: "fake_payment_id", signature: "b2335e3b0801106b84a7faff035df56ecffde06918c9ddd1f0fafbb37a51cc89" };
const WEBHOOK_BODY = '{"a":1,"b":2,"c":{"d":3}}';
const WEBHOOK_SECRET = "123456";
const WEBHOOK_SIGNATURE = "2fe04e22977002e6c7cb553adab8b460cb9e2a4970d5953cb27a8472752e3bbc";

describe("payment signature (Checkout success)", () => {
  it("accepts Razorpay's published vectors", () => {
    expect(verifyPaymentSignature(NODE_PAYMENT, NODE_SECRET)).toBe(true);
    expect(verifyPaymentSignature(PYTHON_PAYMENT, "key_secret")).toBe(true);
    // Upper-case hex and stray spaces are the same digest.
    expect(verifyPaymentSignature({ ...NODE_PAYMENT, signature: ` ${NODE_PAYMENT.signature.toUpperCase()} ` }, NODE_SECRET)).toBe(true);
  });

  it("refuses a wrong signature, a swapped or changed id, another secret, or junk", () => {
    expect(verifyPaymentSignature({ ...NODE_PAYMENT, signature: "sddsfdsfs" }, NODE_SECRET)).toBe(false);
    expect(verifyPaymentSignature({ ...PYTHON_PAYMENT, signature: "test_signature" }, "key_secret")).toBe(false);
    expect(verifyPaymentSignature({ ...NODE_PAYMENT, orderId: NODE_PAYMENT.paymentId, paymentId: NODE_PAYMENT.orderId }, NODE_SECRET)).toBe(false);
    expect(verifyPaymentSignature({ ...NODE_PAYMENT, paymentId: "pay_IH4NVgf4Dreq1m" }, NODE_SECRET)).toBe(false);
    expect(verifyPaymentSignature(NODE_PAYMENT, "another-secret")).toBe(false);
    expect(verifyPaymentSignature({ ...NODE_PAYMENT, signature: "0".repeat(64) }, NODE_SECRET)).toBe(false);
    expect(verifyPaymentSignature({ ...NODE_PAYMENT, orderId: "" }, NODE_SECRET)).toBe(false);
    expect(verifyPaymentSignature({ ...NODE_PAYMENT, paymentId: "" }, NODE_SECRET)).toBe(false);
    expect(verifyPaymentSignature(NODE_PAYMENT, "")).toBe(false);
  });
});

describe("webhook signature", () => {
  it("accepts Razorpay's published vector, as text or bytes", () => {
    expect(verifyWebhookSignature(WEBHOOK_BODY, WEBHOOK_SIGNATURE, WEBHOOK_SECRET)).toBe(true);
    expect(verifyWebhookSignature(new TextEncoder().encode(WEBHOOK_BODY), WEBHOOK_SIGNATURE, WEBHOOK_SECRET)).toBe(true);
  });

  it("is over the raw body: re-serialised or changed JSON fails, as do a missing secret, body or header", () => {
    expect(verifyWebhookSignature('{"a": 1, "b": 2, "c": {"d": 3}}', WEBHOOK_SIGNATURE, WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature('{"a":1,"b":2,"c":{"d":4}}', WEBHOOK_SIGNATURE, WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature(WEBHOOK_BODY, "sdfafds", WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature(WEBHOOK_BODY, WEBHOOK_SIGNATURE, null)).toBe(false);
    expect(verifyWebhookSignature("", WEBHOOK_SIGNATURE, WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature(WEBHOOK_BODY, null, WEBHOOK_SECRET)).toBe(false);
    expect(verifyWebhookSignature(WEBHOOK_BODY, undefined, WEBHOOK_SECRET)).toBe(false);
  });
});

describe("HMAC helpers", () => {
  it("HMAC-SHA256 matches RFC 4231 test case 2", () => {
    expect(hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  });

  it("sameDigest only takes 64 hex characters", () => {
    const digest = hmacSha256Hex("k", "m");
    expect(sameDigest(digest, digest)).toBe(true);
    expect(sameDigest(digest, digest.slice(0, 63))).toBe(false);
    expect(sameDigest(digest, `${digest.slice(0, 63)}g`)).toBe(false);
    expect(sameDigest(digest, 42)).toBe(false);
  });
});
