import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type Browser } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";
import { E2E_RAZORPAY } from "./razorpay-test-keys";

/*
 * P7-T08 (05 §6.4, 06 §7) "done when": a test-mode refund updates the payment + booking status and
 * appears in the timeline. Finance staff refund part of an online payment on the admin booking page
 * (the fake Razorpay answers `pending`), Razorpay's signed `refund.processed` webhook finishes it,
 * and the customer's receipt shows it. A cancelled booking's late-cancel fee: Pay online for the
 * customer, Waive for finance.
 */

test.skip(({ isMobile }) => isMobile, "staff work on a computer; run once");

const sign = (body: string) => createHmac("sha256", E2E_RAZORPAY.webhookSecret).update(body).digest("hex");

async function signedIn(browser: Browser, phone: string, path: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, phone, path);
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  return { context, page };
}

async function financeStaff(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Refund Finance", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', 'Refund Finance', '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'finance', '[]')", [id]);
  return phone;
}

test("finance refunds part of an online payment; Razorpay's webhook finishes it; the customer sees it", async ({ browser }) => {
  test.slow();
  const { id, phone } = await seedBooking(browser);
  const razorpayPaymentId = `pay_E2eRf${Date.now().toString(36)}`;
  const paymentRow = randomUUID();
  await queryDb(
    "UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3), total_due_paise = 19900, payment_status = 'paid', updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [id],
  );
  await queryDb(
    "INSERT INTO payments (id, booking_id, amount_paise, method, status, paid_to, razorpay_order_id, razorpay_payment_id, captured_at, created_at) VALUES (?, ?, 19900, 'razorpay', 'captured', 'company', ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
    [paymentRow, id, `order_E2eRf${Date.now().toString(36)}`, razorpayPaymentId],
  );

  const staff = await signedIn(browser, await financeStaff(), "/en/admin");
  try {
    const page = staff.page;
    await page.goto(`/en/admin/bookings/${id}`);
    const card = page.getByTestId("admin-payments").filter({ visible: true });
    await expect(card.getByTestId("admin-payment")).toContainText("Online · to GharCare · Received");
    await expect(card).toContainText("Can still be refunded: ₹199");
    await card.getByTestId("refund-amount").fill("100");
    await card.getByTestId("refund-open").click();
    const dialog = page.getByRole("dialog", { name: "Refund ₹100 to the customer?" });
    await dialog.getByLabel("Reason (staff only)").fill("E2E: part of the work redone");
    await dialog.getByRole("button", { name: "Refund", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("Refund of ₹100 started. It shows as refunded when Razorpay confirms.");

    // Saved as pending with Razorpay's refund id; the booking keeps its money until Razorpay says so.
    const [refund] = await queryDb<{ id: string; status: string; razorpay_refund_id: string; amount_paise: number }>(
      "SELECT id, status, razorpay_refund_id, amount_paise FROM refunds WHERE payment_id = ?",
      [paymentRow],
    );
    expect(refund).toMatchObject({ status: "pending", amount_paise: 10000 });
    expect(refund!.razorpay_refund_id).toMatch(/^rfnd_/);
    await expect(card.getByTestId("admin-refund")).toHaveAttribute("data-status", "pending");
    await expect(card).toContainText("Can still be refunded: ₹99");

    // Razorpay's webhook: the refund is processed.
    const body = JSON.stringify({
      entity: "event",
      event: "refund.processed",
      payload: { refund: { entity: { id: refund!.razorpay_refund_id, entity: "refund", amount: 10000, payment_id: razorpayPaymentId, status: "processed", notes: { gc_refund: refund!.id } } } },
    });
    const hook = await page.request.post("/api/webhooks/razorpay", {
      data: body,
      headers: { "content-type": "application/json", "x-razorpay-signature": sign(body), "x-razorpay-event-id": `evt_E2eRf${Date.now().toString(36)}` },
    });
    expect(await hook.json()).toEqual({ ok: true, outcome: "applied", note: "partial" });
    const [after] = await queryDb<{ payment_status: string; refunded_paise: number; status: string }>(
      "SELECT b.payment_status, p.refunded_paise, p.status FROM bookings b JOIN payments p ON p.booking_id = b.id WHERE b.id = ?",
      [id],
    );
    expect(after).toEqual({ payment_status: "partially_refunded", refunded_paise: 10000, status: "captured" });

    await page.reload();
    await expect(card.getByTestId("admin-refund")).toHaveAttribute("data-status", "processed");
    await expect(card.getByTestId("admin-payment-refunded")).toHaveText("Refunded ₹100");
    const timeline = page.getByTestId("admin-timeline").filter({ visible: true });
    await expect(timeline.locator('[data-event="refund_started"]')).toContainText("E2E: part of the work redone");
    await expect(timeline.locator('[data-event="refunded"]')).toContainText("Refund processed");
    await expect(timeline.locator('[data-event="refunded"]')).toContainText("Amount: ₹100");
  } finally {
    await staff.context.close();
  }

  // The customer: the receipt stays, with the refund.
  const customer = await signedIn(browser, phone, `/en/app/bookings/${id}`);
  try {
    await expect(customer.page.getByTestId("payment-receipt").filter({ visible: true }).getByTestId("receipt-refunds")).toHaveText("Refunded ₹100");
    const [notice] = await queryDb<{ type: string }>("SELECT type FROM notifications WHERE booking_id = ? AND type = 'refund_processed'", [id]);
    expect(notice?.type).toBe("refund_processed");
  } finally {
    await customer.context.close();
  }
});

test("a late-cancel fee: the customer can pay it online; finance waives it", async ({ browser }) => {
  test.slow();
  const { id, phone } = await seedBooking(browser, { cancelled: true });
  await queryDb("UPDATE bookings SET cancelled_by = 'customer', cancellation_fee_paise = 4900, total_due_paise = 4900 WHERE id = ?", [id]);

  const customer = await signedIn(browser, phone, `/en/app/bookings/${id}`);
  try {
    const fee = customer.page.getByTestId("late-fee").filter({ visible: true });
    await expect(fee).toContainText("Late-cancel fee: ₹49. You can pay it online here.");
    await expect(fee.getByTestId("pay-online-button")).toHaveText("Pay ₹49 online");
    await expect(fee).toContainText("UPI, card or net banking — secured by Razorpay.");
  } finally {
    await customer.context.close();
  }

  const staff = await signedIn(browser, await financeStaff(), "/en/admin");
  try {
    const page = staff.page;
    await page.goto(`/en/admin/bookings/${id}`);
    const lateFee = page.getByTestId("admin-late-fee").filter({ visible: true });
    await expect(lateFee).toContainText("Late-cancel fee · ₹49");
    await lateFee.getByTestId("waive-open").click();
    const dialog = page.getByRole("dialog", { name: "Waive the ₹49 late-cancel fee?" });
    await dialog.getByLabel("Reason (staff only)").fill("E2E: called before the technician left");
    await dialog.getByRole("button", { name: "Waive fee", exact: true }).click();
    // The page refreshes: nothing owed any more, and the timeline says why.
    await expect(lateFee).toHaveCount(0);
    const waived = page.getByTestId("admin-timeline").filter({ visible: true }).locator('[data-event="fee_waived"]');
    await expect(waived).toContainText("Late-cancel fee waived");
    await expect(waived).toContainText("E2E: called before the technician left");
  } finally {
    await staff.context.close();
  }
  const [b] = await queryDb<{ cancellation_fee_paise: number; total_due_paise: number }>("SELECT cancellation_fee_paise, total_due_paise FROM bookings WHERE id = ?", [id]);
  expect(b).toEqual({ cancellation_fee_paise: 0, total_due_paise: 0 });
  expect(await queryDb("SELECT id FROM booking_events WHERE booking_id = ? AND event = 'fee_waived'", [id])).toHaveLength(1);
});
