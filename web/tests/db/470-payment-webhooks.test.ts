import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookingOtps, bookings, notifications, payments, webhookEvents } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { recordPayment } from "@/lib/services/jobs";
import { confirmOnlinePayment, startOnlinePayment } from "@/lib/services/online-payments";
import { handleRazorpayWebhook, MAX_WEBHOOK_BYTES } from "@/lib/services/payment-webhooks";
import type { Order, PaymentsProvider, PaymentsResult } from "@/lib/payments/provider";
import { hmacSha256Hex, verifyPaymentSignature, verifyWebhookSignature } from "@/lib/payments/signature";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P7-T03 (05 §6.3): Razorpay webhooks — signature, one change per event id (a replay changes
// nothing), captured / failed / refunded, and the odd cases answered 200 so Razorpay stops.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const SECRET = "keySecretForWebhookTests01";
const HOOK = "webhook-secret-for-tests";

let acId: string;
let m: Actor;
let c: Actor;
let seq = 0;
const next = (prefix: string) => `${prefix}Wh${Date.now().toString(36)}${String(++seq).padStart(4, "0")}`;

const provider: PaymentsProvider = {
  name: "razorpay",
  mode: "test",
  keyId: "rzp_test_Webhook12345",
  webhooksOn: true,
  createOrder: async ({ amountPaise }): Promise<PaymentsResult<Order>> => ({ ok: true, value: { orderId: next("order_"), amountPaise, currency: "INR" } }),
  verifyPayment: (input) => verifyPaymentSignature(input, SECRET),
  verifyWebhook: (raw, signature) => verifyWebhookSignature(raw, signature, HOOK),
  refund: async () => ({ ok: false, error: "unused" }),
};

type Sent = { body: string; signature: string; eventId: string };
function hook(event: string, payload: Record<string, unknown>, eventId = next("evt_")): Sent {
  const body = JSON.stringify({ entity: "event", account_id: "acc_Test", event, contains: Object.keys(payload), payload, created_at: 1765400000 });
  return { body, signature: hmacSha256Hex(HOOK, body), eventId };
}
const payment = (over: Record<string, unknown>) => ({
  payment: {
    entity: {
      id: next("pay_"),
      entity: "payment",
      amount: 409_900,
      currency: "INR",
      status: "captured",
      method: "upi",
      email: "someone@example.com",
      contact: "+919876543210",
      vpa: "someone@okaxis",
      error_code: null,
      error_reason: null,
      ...over,
    },
  },
});
const refund = (paymentId: string, amount: number, id = next("rfnd_")) => ({ refund: { entity: { id, entity: "refund", amount, payment_id: paymentId, status: "processed" } } });
const send = (s: Sent, deps = {}) => handleRazorpayWebhook(s.body, { signature: s.signature, eventId: s.eventId }, { provider, ...deps });

async function bookingDue(total = 409_900, status: "completed" | "in_repair" = "completed") {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `W${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19_900,
    approvedEstimatePaise: total - 19_900,
    totalDuePaise: total,
    completedAt: new Date(),
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

/** A booking with an open Razorpay order (P7-T02's start). */
async function withOrder(total = 409_900) {
  const id = await bookingDue(total);
  const { orderId } = await startOnlinePayment(c, id, { provider });
  return { id, orderId };
}

const bookingOf = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const rowsOf = (id: string) => db.select().from(payments).where(eq(payments.bookingId, id)).orderBy(payments.id);
const eventsOf = (id: string, event: string) => db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.event, event)));
const logOf = async (eventId: string) => (await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, eventId)))[0];
const mechanicNotices = async (id: string) => (await db.select().from(notifications).where(and(eq(notifications.bookingId, id), eq(notifications.userId, m.userId)))).map((n) => n.type);

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  m = await createTestMechanic("approved", [acId]);
  c = await createTestUser("customer");
  created.push(m.userId, c.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("checks before anything is read", () => {
  it("no webhook secret → 503; too big → 413; bad signature or body → 400", async () => {
    const s = hook("payment.captured", payment({ order_id: "order_Nothing0001" }));
    expect(await send(s, { provider: { ...provider, webhooksOn: false } })).toEqual({ status: 503, body: { error: "WEBHOOKS_OFF" } });
    expect((await send(s, { provider: null })).status).toBe(503);
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    expect((await handleRazorpayWebhook(s.body, { signature: s.signature, eventId: s.eventId })).status).toBe(503);
    vi.unstubAllEnvs();

    const big = "x".repeat(MAX_WEBHOOK_BYTES + 1);
    expect((await handleRazorpayWebhook(big, { signature: hmacSha256Hex(HOOK, big), eventId: null }, { provider })).status).toBe(413);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await send({ ...s, signature: hmacSha256Hex("other", s.body) })).toEqual({ status: 400, body: { error: "BAD_SIGNATURE" } });
    expect((await send({ ...s, body: s.body.replace("409900", "100") })).status).toBe(400); // re-signed body only
    expect((await send({ ...s, signature: "" })).status).toBe(400);
    const junk = "not json";
    expect(await send({ body: junk, signature: hmacSha256Hex(HOOK, junk), eventId: "evt_x" })).toEqual({ status: 400, body: { error: "BAD_BODY" } });
    const noEvent = JSON.stringify({ payload: {} });
    expect((await send({ body: noEvent, signature: hmacSha256Hex(HOOK, noEvent), eventId: "evt_y" })).status).toBe(400);
    expect(warn).toHaveBeenCalledWith("[webhooks] bad signature");
    warn.mockRestore();
    expect(await logOf(s.eventId)).toBeUndefined();
  });
});

describe("payment.captured", () => {
  it("marks the order paid once; the replay changes nothing", async () => {
    const { id, orderId } = await withOrder();
    const s = hook("payment.captured", payment({ order_id: orderId }));
    const payId = JSON.parse(s.body).payload.payment.entity.id as string;
    const at = new Date(Date.now() + 60_000);
    expect(await send(s, { now: at })).toEqual({ status: 200, body: { ok: true, outcome: "applied", note: "paid" } });

    const [row] = await rowsOf(id);
    expect(row).toMatchObject({ status: "captured", razorpayPaymentId: payId, refundedPaise: 0 });
    expect(row!.capturedAt?.getTime()).toBe(at.getTime());
    // Only safe facts are kept: no email, phone or VPA.
    expect(row!.raw).toEqual({ event: "payment.captured", id: payId, status: "captured", method: "upi", amount: 409_900, currency: "INR", order_id: orderId, error_code: null, error_reason: null });
    expect((await bookingOf(id)).paymentStatus).toBe("paid");
    expect(await eventsOf(id, "payment_recorded")).toEqual([expect.objectContaining({ actorType: "system", actorId: null })]);
    expect(await mechanicNotices(id)).toEqual(["payment_received"]);
    expect(await logOf(s.eventId)).toMatchObject({ provider: "razorpay", event: "payment.captured", entityId: payId, bookingId: id, outcome: "applied", note: "paid" });

    // Razorpay retries the same event: nothing changes the second time.
    const before = { row: await rowsOf(id), booking: await bookingOf(id) };
    expect(await send(s, { now: new Date(at.getTime() + 60_000) })).toEqual({ status: 200, body: { ok: true, duplicate: true } });
    expect(await rowsOf(id)).toEqual(before.row);
    expect(await bookingOf(id)).toEqual(before.booking);
    expect(await eventsOf(id, "payment_recorded")).toHaveLength(1);
    expect(await mechanicNotices(id)).toEqual(["payment_received"]);
    expect(await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, s.eventId))).toHaveLength(1);
  });

  it("after Checkout's confirm: already captured, only Razorpay's facts are kept", async () => {
    const { id, orderId } = await withOrder();
    const payId = next("pay_");
    await confirmOnlinePayment(c, id, { orderId, paymentId: payId, signature: hmacSha256Hex(SECRET, `${orderId}|${payId}`) }, { provider });
    const s = hook("payment.captured", payment({ id: payId, order_id: orderId }));
    expect((await send(s)).body).toMatchObject({ outcome: "ignored", note: "already_captured" });
    expect((await rowsOf(id))[0]?.raw).toMatchObject({ event: "payment.captured", id: payId });
    expect(await eventsOf(id, "payment_recorded")).toHaveLength(1);
    // And the other way round: Checkout's confirm after the webhook is a repeat.
    const { id: id2, orderId: order2 } = await withOrder();
    const pay2 = next("pay_");
    await send(hook("payment.captured", payment({ id: pay2, order_id: order2 })));
    expect(await confirmOnlinePayment(c, id2, { orderId: order2, paymentId: pay2, signature: hmacSha256Hex(SECRET, `${order2}|${pay2}`) }, { provider })).toEqual({ paid: true, repeat: true });
  });

  it("a second payment on the same order, or cash meanwhile: money recorded, booking flagged", async () => {
    const { id, orderId } = await withOrder();
    await send(hook("payment.captured", payment({ order_id: orderId })));
    const second = hook("payment.captured", payment({ order_id: orderId }));
    expect((await send(second)).body).toMatchObject({ outcome: "applied", note: "other_payment" });
    expect((await rowsOf(id)).map((r) => r.status)).toEqual(["captured", "captured"]);
    expect((await bookingOf(id)).flags).toEqual(["double_payment"]);

    const cash = await withOrder();
    await recordPayment(m, cash.id, "cash", 409_900);
    expect((await send(hook("payment.captured", payment({ order_id: cash.orderId })))).body).toMatchObject({ outcome: "applied", note: "flagged" });
    expect((await bookingOf(cash.id)).flags).toEqual(["double_payment"]);
  });

  it("unknown order, wrong amount or currency, a payment id seen before, junk entity: ignored, nothing changes", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const unknown = hook("payment.captured", payment({ order_id: "order_NotOurs00000001" }));
    expect((await send(unknown)).body).toEqual({ ok: true, outcome: "ignored", note: "unknown_order" });
    expect(await logOf(unknown.eventId)).toMatchObject({ outcome: "ignored", bookingId: null });
    expect((await send(hook("payment.captured", payment({ order_id: null })))).body).toMatchObject({ note: "unknown_order" });

    const { id, orderId } = await withOrder();
    expect((await send(hook("payment.captured", payment({ order_id: orderId, amount: 100 })))).body).toMatchObject({ note: "amount_mismatch" });
    expect((await send(hook("payment.captured", payment({ order_id: orderId, currency: "USD" })))).body).toMatchObject({ note: "amount_mismatch" });
    const other = await withOrder();
    const shared = next("pay_");
    await send(hook("payment.captured", payment({ id: shared, order_id: other.orderId })));
    expect((await send(hook("payment.captured", payment({ id: shared, order_id: orderId })))).body).toMatchObject({ note: "payment_id_used" });
    expect((await send(hook("payment.captured", { payment: { entity: { id: "nope" } } }))).body).toMatchObject({ note: "bad_entity" });
    expect((await send(hook("order.paid", {}))).body).toMatchObject({ outcome: "ignored", note: "unhandled_event" });
    expect((await rowsOf(id)).map((r) => r.status)).toEqual(["created"]);
    expect((await bookingOf(id)).paymentStatus).toBe("unpaid");
    expect(warn).toHaveBeenCalledWith("[webhooks] ignored", "payment.captured", unknown.eventId, "unknown_order");
    warn.mockRestore();
  });

  it("no event id header: the body's hash is the id, so the same body is still a replay", async () => {
    const { id, orderId } = await withOrder();
    const s = hook("payment.captured", payment({ order_id: orderId }));
    expect((await handleRazorpayWebhook(s.body, { signature: s.signature, eventId: null }, { provider })).body).toMatchObject({ outcome: "applied" });
    expect((await handleRazorpayWebhook(s.body, { signature: s.signature, eventId: "bad id!" }, { provider })).body).toEqual({ ok: true, duplicate: true });
    expect(await eventsOf(id, "payment_recorded")).toHaveLength(1);
  });

  it("the same event delivered twice at the same time: one change, both 200", async () => {
    const { id, orderId } = await withOrder();
    const s = hook("payment.captured", payment({ order_id: orderId }));
    const answers = await Promise.all([send(s), send(s)]);
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    expect(answers.filter((a) => a.body.duplicate === true)).toHaveLength(1);
    expect(await eventsOf(id, "payment_recorded")).toHaveLength(1);
  });
});

describe("payment.failed", () => {
  it("the order fails and the booking logs why; a later success on the same order still settles it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { id, orderId } = await withOrder();
    const failed = hook("payment.failed", payment({ order_id: orderId, status: "failed", error_code: "BAD_REQUEST_ERROR", error_reason: "payment_failed" }));
    expect((await send(failed)).body).toEqual({ ok: true, outcome: "applied", note: "BAD_REQUEST_ERROR" });
    expect((await rowsOf(id))[0]).toMatchObject({ status: "failed", raw: expect.objectContaining({ error_code: "BAD_REQUEST_ERROR" }) });
    expect((await eventsOf(id, "payment_failed"))[0]?.payload).toMatchObject({ code: "BAD_REQUEST_ERROR", reason: "payment_failed" });
    expect((await bookingOf(id)).paymentStatus).toBe("unpaid");
    expect(warn).toHaveBeenCalledWith("[webhooks] payment failed", expect.any(String), "BAD_REQUEST_ERROR", "payment_failed");
    // Replay: no second event.
    expect((await send(failed)).body).toEqual({ ok: true, duplicate: true });
    expect(await eventsOf(id, "payment_failed")).toHaveLength(1);
    // Another failed try (no code): logged too.
    expect((await send(hook("payment.failed", payment({ order_id: orderId, status: "failed" })))).body).toMatchObject({ note: "failed" });
    expect(await eventsOf(id, "payment_failed")).toHaveLength(2);
    // The next tap makes a new order (the failed one isn't reused).
    const { orderId: fresh } = await startOnlinePayment(c, id, { provider });
    expect(fresh).not.toBe(orderId);

    // Then the customer's retry in the same Checkout succeeds: the failed order is paid.
    expect((await send(hook("payment.captured", payment({ order_id: orderId })))).body).toMatchObject({ outcome: "applied", note: "paid" });
    expect((await bookingOf(id)).paymentStatus).toBe("paid");
    // A failure reported after success changes nothing.
    expect((await send(hook("payment.failed", payment({ order_id: orderId, status: "failed" })))).body).toMatchObject({ outcome: "ignored", note: "already_captured" });
    expect((await send(hook("payment.failed", payment({ order_id: "order_NotOurs00000002" })))).body).toMatchObject({ note: "unknown_order" });
    warn.mockRestore();
  });

  it("Checkout's confirm also settles an order a webhook marked failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { id, orderId } = await withOrder();
    await send(hook("payment.failed", payment({ order_id: orderId, status: "failed" })));
    const payId = next("pay_");
    expect(await confirmOnlinePayment(c, id, { orderId, paymentId: payId, signature: hmacSha256Hex(SECRET, `${orderId}|${payId}`) }, { provider })).toEqual({ paid: true, repeat: false });
    vi.restoreAllMocks();
  });
});

describe("refund.processed", () => {
  async function paidOnline(total = 409_900) {
    const { id, orderId } = await withOrder(total);
    const s = hook("payment.captured", payment({ order_id: orderId, amount: total }));
    await send(s);
    return { id, payId: JSON.parse(s.body).payload.payment.entity.id as string };
  }

  it("partial, then the rest: partially_refunded → refunded; each refund once, even under another event id", async () => {
    const { id, payId } = await paidOnline();
    const rfnd = next("rfnd_");
    const part = hook("refund.processed", refund(payId, 100_000, rfnd));
    expect((await send(part)).body).toEqual({ ok: true, outcome: "applied", note: "partial" });
    expect((await rowsOf(id))[0]).toMatchObject({ status: "captured", refundedPaise: 100_000 });
    expect((await bookingOf(id)).paymentStatus).toBe("partially_refunded");
    expect((await eventsOf(id, "refunded"))[0]).toMatchObject({ actorType: "system", payload: expect.objectContaining({ refundId: rfnd, amountPaise: 100_000 }) });

    // The same refund again: as a replay, and under a new event id.
    expect((await send(part)).body).toEqual({ ok: true, duplicate: true });
    expect((await send(hook("refund.processed", refund(payId, 100_000, rfnd)))).body).toMatchObject({ outcome: "ignored", note: "already_refunded" });
    expect((await rowsOf(id))[0]?.refundedPaise).toBe(100_000);

    // More than is left is capped at the amount.
    expect((await send(hook("refund.processed", refund(payId, 999_999)))).body).toMatchObject({ note: "full" });
    expect((await rowsOf(id))[0]).toMatchObject({ status: "refunded", refundedPaise: 409_900 });
    expect((await bookingOf(id)).paymentStatus).toBe("refunded");
    expect((await eventsOf(id, "refunded")).map((e) => (e.payload as { amountPaise: number }).amountPaise)).toEqual([100_000, 309_900]);
  });

  it("refunding the extra of a double payment keeps the booking paid", async () => {
    const { id, orderId } = await withOrder();
    await send(hook("payment.captured", payment({ order_id: orderId })));
    const extra = hook("payment.captured", payment({ order_id: orderId }));
    await send(extra);
    const extraId = JSON.parse(extra.body).payload.payment.entity.id as string;
    expect((await send(hook("refund.processed", refund(extraId, 409_900)))).body).toMatchObject({ note: "full" });
    expect((await bookingOf(id)).paymentStatus).toBe("paid");
  });

  it("a refund of an unknown payment, a junk refund, or one on an unpaid booking", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await send(hook("refund.processed", refund("pay_NotOurs000000001", 100)))).body).toMatchObject({ note: "unknown_payment" });
    expect((await send(hook("refund.processed", { refund: { entity: { id: "rfnd_x" } } }))).body).toMatchObject({ note: "bad_entity" });
    // Flagged (old total) and still unpaid: the refund is recorded, the booking stays unpaid.
    const { id, orderId } = await withOrder(300_000);
    await db.update(bookings).set({ totalDuePaise: 320_000 }).where(eq(bookings.id, id));
    const s = hook("payment.captured", payment({ order_id: orderId, amount: 300_000 }));
    await send(s);
    const payId = JSON.parse(s.body).payload.payment.entity.id as string;
    await send(hook("refund.processed", refund(payId, 300_000)));
    expect(await bookingOf(id)).toMatchObject({ paymentStatus: "unpaid", flags: ["payment_mismatch"] });
    expect((await rowsOf(id))[0]?.status).toBe("refunded");
    vi.restoreAllMocks();
  });
});
