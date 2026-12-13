import { createHmac } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import { loginWithTestOtp } from "./helpers";
import { E2E_RAZORPAY } from "./razorpay-test-keys";

/*
 * Razorpay Checkout for e2e (P7-T02, P7-T09): the page's checkout.js is served by the test. It
 * records what it was opened with, then asks the test what happens, and hands back a result signed
 * here with the e2e test secret — or closes, fails, is tampered with, or never answers (the phone
 * closed the app after paying; only Razorpay's webhook can tell the server).
 */

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
const FAKE_CHECKOUT = `window.Razorpay = function (o) {
  var failed = null;
  this.on = function (event, cb) { if (event === "payment.failed") failed = cb; };
  this.open = function () {
    window.__rzpOpened = { key: o.key, amount: o.amount, currency: o.currency, order: o.order_id, contact: o.prefill && o.prefill.contact };
    window.__rzpPay(o.order_id).then(function (r) {
      if (r === "dismiss") return o.modal.ondismiss();
      if (r === "failed") { if (failed) failed({ error: { code: "BAD_REQUEST_ERROR" } }); return o.modal.ondismiss(); }
      o.handler(r);
    });
  };
};`;

export type CheckoutMode = "dismiss" | "failed" | "tampered" | "pay" | "lost";

let n = 0;
const newPaymentId = () => `pay_E2e${Date.now().toString(36)}${(n++).toString(36)}`.slice(0, 22);
const sign = (secret: string, text: string) => createHmac("sha256", secret).update(text).digest("hex");

/** The customer's phone, signed in on `path`, with the fake Checkout. `state.paid` is the payment Razorpay took. */
export async function customerWithCheckout(browser: Browser, phone: string, path: string) {
  const state = { mode: "pay" as CheckoutMode, paid: null as null | { orderId: string; paymentId: string } };
  // Blocked service worker: page.route only sees requests the page makes itself (checkout.js).
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  await page.route(CHECKOUT_SRC, (route) => route.fulfill({ contentType: "application/javascript", body: FAKE_CHECKOUT }));
  await page.exposeFunction("__rzpPay", (orderId: string) => {
    const pay = newPaymentId();
    if (state.mode === "dismiss" || state.mode === "failed") return state.mode;
    // The attacker can't sign: they changed the amount in the browser and forged the signature.
    if (state.mode === "tampered") return { razorpay_order_id: orderId, razorpay_payment_id: pay, razorpay_signature: sign("a-guessed-secret", `${orderId}|${pay}`) };
    state.paid = { orderId, paymentId: pay };
    if (state.mode === "lost") return new Promise(() => {}); // Razorpay has the money; the page never hears.
    return { razorpay_order_id: orderId, razorpay_payment_id: pay, razorpay_signature: sign(E2E_RAZORPAY.secret, `${orderId}|${pay}`) };
  });
  await loginWithTestOtp(page, phone, path);
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  return { context, page, state };
}

/** What the page opened Checkout with. */
export const opened = (page: Page) => page.evaluate(() => (window as unknown as { __rzpOpened?: Record<string, unknown> }).__rzpOpened ?? null);

/** A signed Razorpay webhook body for `payment.captured`, as Razorpay sends it. */
export function capturedWebhook(paid: { orderId: string; paymentId: string }, amountPaise: number) {
  const body = JSON.stringify({
    entity: "event",
    event: "payment.captured",
    payload: { payment: { entity: { id: paid.paymentId, amount: amountPaise, currency: "INR", status: "captured", method: "upi", order_id: paid.orderId } } },
  });
  return { body, signature: sign(E2E_RAZORPAY.webhookSecret, body) };
}
