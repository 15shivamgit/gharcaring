import { expect, test, type Browser, type Page } from "@playwright/test";
import { capturedWebhook, customerWithCheckout, opened } from "./fake-checkout";
import { approvedPartner, queryDb, seedBooking } from "./helpers";

/*
 * P7-T09 (guides/06 §2, flow 10): online payment end to end — pay → webhook → paid → invoice —
 * against the fake Razorpay (orders API in fake-razorpay.mjs, Checkout in fake-checkout.ts, the
 * webhook signed with the e2e secret and posted to the real route). Both orders of arrival:
 *  1. the phone never hears back from Checkout (app closed after paying): Razorpay's
 *     `payment.captured` webhook alone makes the booking paid and issues the invoice;
 *  2. Checkout's confirm first, then the webhook: nothing is paid, posted or invoiced twice.
 * The same flow by hand with Razorpay's test mode: guides/06 §5 "Online payment in Razorpay test mode".
 */

test.skip(({ isMobile }) => !isMobile, "the customer pays on a phone");

const TOTAL = 409900; // ₹199 inspection + ₹3,900 approved repair

/** A completed, unpaid ₹4,099 job of a fresh partner, and its customer. */
async function completedJob(page: Page, browser: Browser) {
  const mechanicId = await approvedPartner(page);
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), status = 'completed', completed_at = UTC_TIMESTAMP(3), approved_estimate_paise = 390000, total_due_paise = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [mechanicId, TOTAL, id],
  );
  return { id, phone, mechanicId };
}

/** Razorpay calls the webhook route, signed, with its own event id. */
async function sendWebhook(page: Page, hook: { body: string; signature: string }, eventId: string) {
  const response = await page.request.post("/api/webhooks/razorpay", {
    data: hook.body,
    headers: { "content-type": "application/json", "x-razorpay-signature": hook.signature, "x-razorpay-event-id": eventId },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

/** Paid exactly once: one captured payment, one "payment recorded", one invoice, one set of ledger entries. */
async function expectPaidOnce(id: string, mechanicId: string, paymentId: string) {
  const [b] = await queryDb<{ payment_status: string; status: string }>("SELECT payment_status, status FROM bookings WHERE id = ?", [id]);
  expect(b).toEqual({ payment_status: "paid", status: "completed" });
  const pays = await queryDb<{ status: string; amount_paise: number; razorpay_payment_id: string }>(
    "SELECT status, amount_paise, razorpay_payment_id FROM payments WHERE booking_id = ?",
    [id],
  );
  expect(pays).toEqual([{ status: "captured", amount_paise: TOTAL, razorpay_payment_id: paymentId }]);
  expect(await queryDb("SELECT id FROM booking_events WHERE booking_id = ? AND event = 'payment_recorded'", [id])).toHaveLength(1);
  const invoices = await queryDb<{ number: string; amount_paise: number }>("SELECT number, amount_paise FROM invoices WHERE booking_id = ?", [id]);
  expect(invoices).toHaveLength(1);
  expect(invoices[0]!.amount_paise).toBe(TOTAL);
  expect(invoices[0]!.number).toMatch(/^GC\/INV\/\d{4}-\d{2}\/\d{5}$/);
  const earnings = await queryDb<{ mechanic_id: string; amount_paise: number }>(
    "SELECT mechanic_id, amount_paise FROM mechanic_ledger WHERE booking_id = ? AND entry_type = 'job_earning'",
    [id],
  );
  expect(earnings).toEqual([{ mechanic_id: mechanicId, amount_paise: TOTAL }]);
  const told = await queryDb<{ user_id: string }>("SELECT user_id FROM notifications WHERE booking_id = ? AND type = 'payment_received'", [id]);
  expect(told).toEqual([{ user_id: mechanicId }]);
  return invoices[0]!.number;
}

/** The customer's receipt says paid online, with the invoice, and the PDF downloads. */
async function expectReceiptWithInvoice(c: Page, id: string, number: string) {
  const receipt = c.getByTestId("payment-receipt").filter({ visible: true });
  await expect(receipt.getByTestId("receipt-method")).toHaveText("Paid online");
  await expect(receipt.getByTestId("receipt-amount")).toHaveText("₹4,099");
  await expect(c.getByTestId("pay-online")).toHaveCount(0);
  await expect(receipt.getByTestId("invoice-number")).toHaveText(`Invoice ${number}`);
  await expect(receipt.getByTestId("invoice-download")).toHaveAttribute("href", `/api/bookings/${id}/invoice?lang=en`);
  const pdf = await c.request.get(`/api/bookings/${id}/invoice?lang=en`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect(pdf.headers()["content-disposition"]).toContain(`${number.replaceAll("/", "-")}.pdf`);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
}

test("the phone never hears back from Checkout: Razorpay's webhook pays the booking and the invoice follows", async ({ page, browser }) => {
  test.slow();
  const { id, phone, mechanicId } = await completedJob(page, browser);
  const customer = await customerWithCheckout(browser, phone, `/en/app/bookings/${id}`);
  const c = customer.page;
  try {
    customer.state.mode = "lost";
    await c.getByTestId("pay-online-button").click();
    await expect.poll(() => opened(c)).toMatchObject({ amount: TOTAL, currency: "INR" });
    await expect.poll(() => customer.state.paid).not.toBeNull();
    const paid = customer.state.paid!;
    // Razorpay has the money, the server doesn't know yet.
    const [waiting] = await queryDb<{ payment_status: string }>("SELECT payment_status FROM bookings WHERE id = ?", [id]);
    expect(waiting?.payment_status).toBe("unpaid");
    expect(await queryDb("SELECT id FROM invoices WHERE booking_id = ?", [id])).toEqual([]);

    // Razorpay's webhook: paid.
    const hook = capturedWebhook(paid, TOTAL);
    const eventId = `evt_E2eLost${Date.now().toString(36)}`;
    expect(await sendWebhook(c, hook, eventId)).toEqual({ ok: true, outcome: "applied", note: "paid" });
    // Razorpay retries the same event: nothing changes.
    expect(await sendWebhook(c, hook, eventId)).toEqual({ ok: true, duplicate: true });
    const number = await expectPaidOnce(id, mechanicId, paid.paymentId);

    // The customer opens the booking again: receipt and invoice.
    await c.reload();
    await expectReceiptWithInvoice(c, id, number);
  } finally {
    await customer.context.close();
  }

  // The technician sees it was paid.
  await page.goto(`/en/partner/jobs/${id}`);
  await expect(page.getByTestId("job-status-line")).toHaveText("Job completed. Collected ₹4,099.");
});

test("Checkout's confirm pays first; Razorpay's webhook for the same payment then changes nothing", async ({ page, browser }) => {
  test.slow();
  const { id, phone, mechanicId } = await completedJob(page, browser);
  const customer = await customerWithCheckout(browser, phone, `/en/app/bookings/${id}`);
  const c = customer.page;
  try {
    await c.getByTestId("pay-online-button").click();
    await expect(c.getByTestId("payment-receipt").filter({ visible: true }).getByTestId("receipt-method")).toHaveText("Paid online");
    const paid = customer.state.paid!;
    const number = await expectPaidOnce(id, mechanicId, paid.paymentId);

    const hook = capturedWebhook(paid, TOTAL);
    expect(await sendWebhook(c, hook, `evt_E2eLate${Date.now().toString(36)}`)).toEqual({ ok: true, outcome: "ignored", note: "already_captured" });
    expect(await expectPaidOnce(id, mechanicId, paid.paymentId)).toBe(number);
    await c.reload();
    await expectReceiptWithInvoice(c, id, number);
  } finally {
    await customer.context.close();
  }
});
