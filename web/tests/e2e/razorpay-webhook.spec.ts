import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { queryDb, seedBooking } from "./helpers";
import { E2E_RAZORPAY } from "./razorpay-test-keys";

/*
 * P7-T03 (05 §6.3): the real route — an unsigned call is refused, a signed `payment.captured`
 * pays the booking, and Razorpay's retry of the same event changes nothing.
 */

test.skip(({ isMobile }) => isMobile, "a server route: once is enough");

const URL = "/api/webhooks/razorpay";
const sign = (body: string) => createHmac("sha256", E2E_RAZORPAY.webhookSecret).update(body).digest("hex");

test("signed payment.captured pays the booking once; unsigned or forged calls are refused", async ({ request, browser }) => {
  test.slow();
  const { id } = await seedBooking(browser);
  const orderId = `order_E2eHook${Date.now().toString(36)}`;
  const paymentId = `pay_E2eHook${Date.now().toString(36)}`;
  await queryDb("UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3), total_due_paise = 19900, updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
  await queryDb(
    "INSERT INTO payments (id, booking_id, amount_paise, method, status, paid_to, razorpay_order_id, created_at) VALUES (?, ?, 19900, 'razorpay', 'created', 'company', ?, UTC_TIMESTAMP(3))",
    [randomUUID(), id, orderId],
  );

  const body = JSON.stringify({
    entity: "event",
    event: "payment.captured",
    payload: { payment: { entity: { id: paymentId, amount: 19900, currency: "INR", status: "captured", method: "card", order_id: orderId, email: "x@example.com" } } },
  });
  const eventId = `evt_E2e${Date.now().toString(36)}`;
  const post = (signature: string, data = body) =>
    request.post(URL, { data, headers: { "content-type": "application/json", "x-razorpay-signature": signature, "x-razorpay-event-id": eventId } });

  // Unsigned / forged: 400, nothing recorded.
  expect((await request.post(URL, { data: body, headers: { "content-type": "application/json" } })).status()).toBe(400);
  expect((await post(sign(body), body.replace("19900", "100"))).status()).toBe(400);
  expect(await queryDb("SELECT id FROM webhook_events WHERE event_id = ?", [eventId])).toEqual([]);

  const first = await post(sign(body));
  expect(first.status()).toBe(200);
  expect(await first.json()).toEqual({ ok: true, outcome: "applied", note: "paid" });
  expect(first.headers()["cache-control"]).toContain("no-store");
  const [b] = await queryDb<{ payment_status: string }>("SELECT payment_status FROM bookings WHERE id = ?", [id]);
  expect(b?.payment_status).toBe("paid");
  const [p] = await queryDb<{ status: string; razorpay_payment_id: string; raw: string | Record<string, unknown> }>(
    "SELECT status, razorpay_payment_id, raw FROM payments WHERE booking_id = ?",
    [id],
  );
  expect(p).toMatchObject({ status: "captured", razorpay_payment_id: paymentId });
  expect(JSON.stringify(p?.raw)).not.toContain("example.com");

  // Razorpay retries: same answer shape, no second change.
  const again = await post(sign(body));
  expect(await again.json()).toEqual({ ok: true, duplicate: true });
  expect(await queryDb("SELECT id FROM booking_events WHERE booking_id = ? AND event = 'payment_recorded'", [id])).toHaveLength(1);
  expect(await queryDb("SELECT id FROM webhook_events WHERE event_id = ?", [eventId])).toHaveLength(1);
});
