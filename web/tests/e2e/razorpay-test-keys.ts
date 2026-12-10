// Razorpay test keys made for e2e only (P7-T02, 05 §6.2): not real keys, used nowhere else. The
// e2e server gets them with RAZORPAY_API_URL pointing at tests/e2e/fake-razorpay.mjs, and the
// specs sign Checkout results with the secret.
export const E2E_RAZORPAY = {
  keyId: "rzp_test_E2eOnlyNotReal01",
  secret: "e2eOnlyNotARealRazorpaySecret01",
  webhookSecret: "e2e-only-webhook-secret-not-real",
  port: 3299,
} as const;
