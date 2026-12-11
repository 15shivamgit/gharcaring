import { createHmac } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking } from "./helpers";
import { E2E_RAZORPAY } from "./razorpay-test-keys";

/*
 * P7-T02 (05 §6.2): the technician completes with "Customer pays online"; the customer pays in
 * the app. The server makes the order with the amount from MySQL (at the fake Razorpay API, see
 * playwright.config.ts); this spec serves its own checkout.js that hands back a result signed
 * here with the e2e test secret — or closes, fails, or is tampered with.
 */

test.skip(({ isMobile }) => !isMobile, "the partner app and the customer app are used on a phone");

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
// Stands in for Razorpay's popup: records what it was opened with, then asks the test what happens.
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

type Mode = "dismiss" | "failed" | "tampered" | "pay";
let n = 0;
const paymentId = () => `pay_E2e${Date.now().toString(36)}${(n++).toString(36)}`.slice(0, 22);
const sign = (secret: string, orderId: string, payment: string) => createHmac("sha256", secret).update(`${orderId}|${payment}`).digest("hex");

async function customerWithCheckout(browser: Browser, phone: string, id: string) {
  const state = { mode: "pay" as Mode, paid: null as null | { orderId: string; paymentId: string } };
  // Blocked service worker: page.route only sees requests the page makes itself (checkout.js).
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  await page.route(CHECKOUT_SRC, (route) => route.fulfill({ contentType: "application/javascript", body: FAKE_CHECKOUT }));
  await page.exposeFunction("__rzpPay", (orderId: string) => {
    const pay = paymentId();
    if (state.mode === "dismiss" || state.mode === "failed") return state.mode;
    // The attacker can't sign: they changed the amount in the browser and forged the signature.
    if (state.mode === "tampered") return { razorpay_order_id: orderId, razorpay_payment_id: pay, razorpay_signature: sign("a-guessed-secret", orderId, pay) };
    state.paid = { orderId, paymentId: pay };
    return { razorpay_order_id: orderId, razorpay_payment_id: pay, razorpay_signature: sign(E2E_RAZORPAY.secret, orderId, pay) };
  });
  await loginWithTestOtp(page, phone, `/en/app/bookings/${id}`);
  await expect(page).toHaveURL(new RegExp(`/en/app/bookings/${id}$`));
  return { context, page, state };
}

const opened = (page: Page) => page.evaluate(() => (window as unknown as { __rzpOpened?: Record<string, unknown> }).__rzpOpened ?? null);

test("Customer pays online: the order is the database's amount, tampering is refused, then paid", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page);
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3), status = 'in_repair', approved_estimate_paise = 390000, total_due_paise = 409900 WHERE id = ?",
    [mechanicId, id],
  );

  // The technician: Complete job → Customer pays online.
  await page.goto(`/en/partner/jobs/${id}`);
  await page.getByTestId("job-action").filter({ visible: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: /^Customer pays online/ }).check();
  await expect(sheet.getByTestId("collect-check")).toHaveText("The customer pays ₹4,099 in the GharCare app. You'll be told when it's paid. Don't take cash too.");
  await expect(sheet.getByTestId("collect-confirm")).toHaveText("Complete — customer pays online");
  await sheet.getByTestId("collect-confirm").click();
  await expect(page.getByTestId("job-status")).toHaveText("Completed");
  await expect(page.getByTestId("job-status-line")).toHaveText("Waiting for ₹4,099. The customer can pay online in their app, or collect cash / UPI.");
  expect(await queryDb("SELECT id FROM payments WHERE booking_id = ?", [id])).toEqual([]);
  const [due] = await queryDb<{ type: string }>("SELECT type FROM notifications WHERE booking_id = ? AND type = 'payment_due'", [id]);
  expect(due?.type).toBe("payment_due");

  const customer = await customerWithCheckout(browser, phone, id);
  const c = customer.page;
  const button = c.getByTestId("pay-online-button");
  try {
    await expect(button).toHaveText("Pay ₹4,099 online");
    await expect(c.getByTestId("payment-due")).toHaveCount(0);

    // Closed without paying: nothing happens.
    customer.state.mode = "dismiss";
    await button.click();
    await expect(button).toBeEnabled();
    expect(await opened(c)).toMatchObject({ key: E2E_RAZORPAY.keyId, amount: 409900, currency: "INR", contact: `+91${phone}` });
    const orders = await queryDb<{ amount_paise: number; status: string; razorpay_order_id: string }>(
      "SELECT amount_paise, status, razorpay_order_id FROM payments WHERE booking_id = ?",
      [id],
    );
    expect(orders).toEqual([{ amount_paise: 409900, status: "created", razorpay_order_id: (await opened(c))!.order }]);

    // Failed inside Checkout: told so, money comes back by itself.
    customer.state.mode = "failed";
    await button.click();
    await expect(c.getByText("Payment didn't go through.", { exact: false })).toBeVisible();

    // Tampered: refused; still unpaid; the same order was reused for every attempt.
    customer.state.mode = "tampered";
    await button.click();
    await expect(c.getByText("We couldn't confirm this payment.", { exact: false })).toBeVisible();
    const [stillDue] = await queryDb<{ payment_status: string }>("SELECT payment_status FROM bookings WHERE id = ?", [id]);
    expect(stillDue?.payment_status).toBe("unpaid");
    expect(await queryDb("SELECT id FROM payments WHERE booking_id = ?", [id])).toHaveLength(1);

    // Paid: the receipt says online.
    customer.state.mode = "pay";
    await button.click();
    const receipt = c.getByTestId("payment-receipt");
    await expect(receipt.getByTestId("receipt-method")).toHaveText("Paid online");
    await expect(receipt.getByTestId("receipt-amount")).toHaveText("₹4,099");
    await expect(c.getByTestId("pay-online")).toHaveCount(0);
  } finally {
    await customer.context.close();
  }

  const [pay] = await queryDb<{ amount_paise: number; method: string; paid_to: string; status: string; razorpay_payment_id: string; captured: number }>(
    "SELECT amount_paise, method, paid_to, status, razorpay_payment_id, captured_at IS NOT NULL AS captured FROM payments WHERE booking_id = ?",
    [id],
  );
  expect(pay).toEqual({ amount_paise: 409900, method: "razorpay", paid_to: "company", status: "captured", razorpay_payment_id: customer.state.paid!.paymentId, captured: 1 });
  const [b] = await queryDb<{ payment_status: string }>("SELECT payment_status FROM bookings WHERE id = ?", [id]);
  expect(b?.payment_status).toBe("paid");
  const [told] = await queryDb<{ user_id: string }>("SELECT user_id FROM notifications WHERE booking_id = ? AND type = 'payment_received'", [id]);
  expect(told?.user_id).toBe(mechanicId);
  // P7-T04: GharCare holds the money → the partner is owed it less the commission (the percent
  // from the entry's note: admin-settings.spec may change the setting meanwhile).
  const ledger = await queryDb<{ entry_type: string; amount_paise: number; note: string | null }>(
    "SELECT entry_type, amount_paise, note FROM mechanic_ledger WHERE booking_id = ? ORDER BY entry_type",
    [id],
  );
  const percent = Number(ledger.find((r) => r.entry_type === "commission")?.note?.replace("%", "") ?? 0);
  expect(ledger.map(({ entry_type, amount_paise }) => [entry_type, amount_paise])).toEqual([
    ["job_earning", 409900],
    ...(percent > 0 ? [["commission", -Math.round((409900 * percent) / 100)]] : []),
  ]);

  // The technician sees it was paid.
  await page.reload();
  await expect(page.getByTestId("job-status-line")).toHaveText("Job completed. Collected ₹4,099.");
  await expect(page.getByTestId("job-action")).toHaveCount(0);
});
