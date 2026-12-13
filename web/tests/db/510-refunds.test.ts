import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, appSettings, bookingEvents, bookingOtps, bookings, invoices, notifications, payments, refunds, webhookEvents } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForAdmin, getBookingForCustomer } from "@/lib/data/bookings";
import { owedLateFeeOf } from "@/lib/data/refunds";
import { cancelBooking, createBooking } from "@/lib/services/bookings";
import { recordPayment } from "@/lib/services/jobs";
import { confirmOnlinePayment, startOnlinePayment } from "@/lib/services/online-payments";
import { handleRazorpayWebhook } from "@/lib/services/payment-webhooks";
import { startRefund, waiveCancellationFee } from "@/lib/services/refunds";
import type { Order, PaymentsProvider, PaymentsResult, Refund } from "@/lib/payments/provider";
import { hmacSha256Hex, verifyPaymentSignature, verifyWebhookSignature } from "@/lib/payments/signature";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P7-T08 (05 §6.4, 06 §7): staff refunds through Razorpay, finished by the webhook; the
// late-cancel fee paid online, carried to the next booking, or waived.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const SECRET = "keySecretForRefundTests01";
const HOOK = "webhook-secret-for-refunds";

let acId: string;
let m: Actor;
let c: Actor & { addressId: string };
let finance: Actor;
let seq = 0;
const next = (prefix: string) => `${prefix}Rf${Date.now().toString(36)}${String(++seq).padStart(4, "0")}`;

type RefundCall = { paymentId: string; amountPaise: number; notes?: Record<string, string | number> };
const refundCalls: RefundCall[] = [];
let refundAnswer: (call: RefundCall) => PaymentsResult<Refund> = () => ({ ok: true, value: { refundId: next("rfnd_"), amountPaise: 0, status: "pending" } });

const provider: PaymentsProvider = {
  name: "razorpay",
  mode: "test",
  keyId: "rzp_test_Refunds12345",
  webhooksOn: true,
  createOrder: async ({ amountPaise }): Promise<PaymentsResult<Order>> => ({ ok: true, value: { orderId: next("order_"), amountPaise, currency: "INR" } }),
  verifyPayment: (input) => verifyPaymentSignature(input, SECRET),
  verifyWebhook: (raw, signature) => verifyWebhookSignature(raw, signature, HOOK),
  refund: async (call) => {
    refundCalls.push(call);
    const answer = refundAnswer(call);
    return answer.ok ? { ok: true, value: { ...answer.value, amountPaise: call.amountPaise } } : answer;
  },
};
const deps = { provider };

function hook(event: string, entity: Record<string, unknown>) {
  const body = JSON.stringify({ entity: "event", event, payload: { refund: { entity: { entity: "refund", ...entity } } } });
  return handleRazorpayWebhook(body, { signature: hmacSha256Hex(HOOK, body), eventId: next("evt_") }, { provider });
}
const processed = (refundId: string, paymentId: string, amount: number, notes: unknown = []) =>
  hook("refund.processed", { id: refundId, payment_id: paymentId, amount, status: "processed", notes });

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  const error = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function insertBooking(over: Partial<typeof bookings.$inferInsert> = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `R${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status: "completed",
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19_900,
    approvedEstimatePaise: 390_000,
    totalDuePaise: 409_900,
    completedAt: new Date(),
    // Staff-made, so these don't use up the customer's daily booking limit (the carry test books for real).
    createdBy: finance.userId,
    flags: [],
    ...over,
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

/** A completed booking the customer paid online: its booking id and our payment row. */
async function paidOnline(over: Partial<typeof bookings.$inferInsert> = {}) {
  const id = await insertBooking(over);
  const { orderId } = await startOnlinePayment(c, id, deps);
  const paymentId = next("pay_");
  await confirmOnlinePayment(c, id, { orderId, paymentId, signature: hmacSha256Hex(SECRET, `${orderId}|${paymentId}`) }, deps);
  const [row] = await db.select().from(payments).where(eq(payments.razorpayPaymentId, paymentId));
  return { id, row: row!, rzp: paymentId };
}

const bookingOf = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const paymentOf = async (id: string) => (await db.select().from(payments).where(eq(payments.id, id)))[0]!;
const refundsOf = (bookingId: string) => db.select().from(refunds).where(eq(refunds.bookingId, bookingId)).orderBy(refunds.id);
const eventsOf = async (id: string, event: string) => db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.event, event)));
const noticesOf = async (id: string, userId: string) =>
  (await db.select().from(notifications).where(and(eq(notifications.bookingId, id), eq(notifications.userId, userId)))).map((n) => n.type);
const carryOn = (on: boolean) =>
  on
    ? db.insert(appSettings).values({ key: "late_cancel_fee_next_booking", value: true }).onDuplicateKeyUpdate({ set: { value: true } })
    : db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_next_booking"));

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  m = await createTestMechanic("approved", [acId]);
  const user = await createTestUser("customer");
  const address = await createAddress(user, { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134", lat: 25.4182, lng: 86.1272 });
  c = { ...user, addressId: address.id };
  finance = await createTestStaff("finance", ["Begusarai"]);
  created.push(m.userId, c.userId, finance.userId);
});

beforeEach(() => {
  refundCalls.length = 0;
  refundAnswer = () => ({ ok: true, value: { refundId: next("rfnd_"), amountPaise: 0, status: "pending" } });
});

afterAll(async () => {
  await carryOn(false);
  await deleteTestUsers(created);
  await closeDb();
});

describe("startRefund → webhook", () => {
  it("a full refund: pending with Razorpay's id and our note, then the webhook makes it refunded; a replay changes nothing", async () => {
    const { id, row, rzp } = await paidOnline();
    const started = await startRefund(finance, { paymentId: row.id, amountPaise: 409_900, reason: "Customer not happy, full refund" }, deps);
    expect(started).toMatchObject({ amountPaise: 409_900, status: "pending" });
    expect(refundCalls).toEqual([{ paymentId: rzp, amountPaise: 409_900, notes: { gc_refund: started.id, booking_code: (await bookingOf(id)).code } }]);
    const [r] = await refundsOf(id);
    expect(r).toMatchObject({ status: "pending", amountPaise: 409_900, createdBy: finance.userId, reason: "Customer not happy, full refund" });
    expect(r!.razorpayRefundId).toMatch(/^rfnd_/);
    expect(await eventsOf(id, "refund_started")).toHaveLength(1);
    expect((await bookingOf(id)).paymentStatus).toBe("paid"); // nothing moves until Razorpay says so
    const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, finance.userId), eq(adminAuditLog.targetId, row.id)));
    expect(audit).toMatchObject({ action: "payment.refund", targetTable: "payments" });

    const answer = await processed(r!.razorpayRefundId!, rzp, 409_900);
    expect(answer.body).toMatchObject({ outcome: "applied", note: "full" });
    expect(await paymentOf(row.id)).toMatchObject({ status: "refunded", refundedPaise: 409_900 });
    expect(await bookingOf(id)).toMatchObject({ paymentStatus: "refunded" });
    expect((await refundsOf(id))[0]).toMatchObject({ status: "processed" });
    expect((await refundsOf(id))[0]!.processedAt).not.toBeNull();
    const [event] = await eventsOf(id, "refunded");
    expect(event!.payload).toMatchObject({ amountPaise: 409_900, refundId: r!.razorpayRefundId });
    expect(await noticesOf(id, c.userId)).toContain("refund_processed");

    // The same refund under a new event id: already done.
    expect((await processed(r!.razorpayRefundId!, rzp, 409_900)).body).toMatchObject({ outcome: "ignored", note: "already_refunded" });
    expect(await paymentOf(row.id)).toMatchObject({ refundedPaise: 409_900 });
    expect(await eventsOf(id, "refunded")).toHaveLength(1);

    // The customer: the receipt stays, with the refund; the invoice is unchanged.
    const mine = await getBookingForCustomer(c, id);
    expect(mine.payment).toMatchObject({ amountPaise: 409_900 });
    expect(mine.refunds).toEqual({ refundedPaise: 409_900, pendingPaise: 0 });
    expect(await db.select().from(invoices).where(eq(invoices.bookingId, id))).toHaveLength(1);
    // Nothing more to refund.
    await rejects(startRefund(finance, { paymentId: row.id, amountPaise: 100, reason: "One more time please" }, deps), "NOT_ALLOWED");
  });

  it("partial refunds count what is still on its way; two at once can't pass the amount", async () => {
    const { id, row, rzp } = await paidOnline();
    await startRefund(finance, { paymentId: row.id, amountPaise: 100_000, reason: "Part of the repair redone" }, deps);
    await rejects(startRefund(finance, { paymentId: row.id, amountPaise: 309_901, reason: "Too much in total" }, deps), "REFUND_TOO_MUCH");
    const both = await Promise.allSettled([
      startRefund(finance, { paymentId: row.id, amountPaise: 200_000, reason: "Two staff at once A" }, deps),
      startRefund(finance, { paymentId: row.id, amountPaise: 200_000, reason: "Two staff at once B" }, deps),
    ]);
    expect(both.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(((both.find((x) => x.status === "rejected") as PromiseRejectedResult).reason as AppError).code).toBe("REFUND_TOO_MUCH");

    const [first] = await refundsOf(id);
    await processed(first!.razorpayRefundId!, rzp, 100_000);
    expect(await paymentOf(row.id)).toMatchObject({ status: "captured", refundedPaise: 100_000 });
    expect((await bookingOf(id)).paymentStatus).toBe("partially_refunded");
    expect((await getBookingForCustomer(c, id)).refunds).toEqual({ refundedPaise: 100_000, pendingPaise: 200_000 });
    const admin = await getBookingForAdmin(finance, id);
    expect(admin.payments![0]).toMatchObject({ refundablePaise: 109_900, refundedPaise: 100_000 });
    expect(admin.payments![0]!.refunds.map((r) => r.status).sort()).toEqual(["pending", "processed"]);
  });

  it("Razorpay already processed it: applied at once, and its later webhook changes nothing", async () => {
    const { id, row, rzp } = await paidOnline();
    let rid = "";
    refundAnswer = () => ({ ok: true, value: { refundId: (rid = next("rfnd_")), amountPaise: 0, status: "processed" } });
    expect((await startRefund(finance, { paymentId: row.id, amountPaise: 9_900, reason: "Goodwill discount" }, deps)).status).toBe("processed");
    expect(await paymentOf(row.id)).toMatchObject({ refundedPaise: 9_900 });
    expect((await bookingOf(id)).paymentStatus).toBe("partially_refunded");
    expect((await processed(rid, rzp, 9_900)).body).toMatchObject({ note: "already_refunded" });
  });

  it("refused by Razorpay: failed, the amount free again; a timeout says check first, and its late webhook still applies it by our note", async () => {
    const { id, row, rzp } = await paidOnline();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    refundAnswer = () => ({ ok: false, error: "http_400" });
    await rejects(startRefund(finance, { paymentId: row.id, amountPaise: 409_900, reason: "Refused by the bank" }, deps), "PAYMENT_PROVIDER_ERROR");
    expect((await refundsOf(id))[0]).toMatchObject({ status: "failed", error: "http_400", razorpayRefundId: null });
    expect(await eventsOf(id, "refund_failed")).toHaveLength(1);

    refundAnswer = () => ({ ok: false, error: "timeout" });
    await rejects(startRefund(finance, { paymentId: row.id, amountPaise: 409_900, reason: "Razorpay was slow" }, deps), "REFUND_UNSURE");
    const timedOut = (await refundsOf(id))[1]!;
    expect(timedOut).toMatchObject({ status: "failed", error: "timeout" });
    // It went through after all: Razorpay's webhook carries our note.
    const late = next("rfnd_");
    expect((await processed(late, rzp, 409_900, { gc_refund: timedOut.id })).body).toMatchObject({ outcome: "applied", note: "full" });
    expect((await refundsOf(id))[1]).toMatchObject({ status: "processed", razorpayRefundId: late });
    expect((await bookingOf(id)).paymentStatus).toBe("refunded");
    warn.mockRestore();
  });

  it("refund.failed: the row fails and staff see it; nothing else changes; unknown refunds are ignored", async () => {
    const { id, row, rzp } = await paidOnline();
    await startRefund(finance, { paymentId: row.id, amountPaise: 50_000, reason: "Part refund attempt" }, deps);
    const [r] = await refundsOf(id);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = await hook("refund.failed", { id: r!.razorpayRefundId, payment_id: rzp, amount: 50_000, status: "failed", error_code: "BAD_REQUEST_ERROR" });
    expect(failed.body).toMatchObject({ outcome: "applied", note: "refund_failed" });
    expect((await refundsOf(id))[0]).toMatchObject({ status: "failed", error: "BAD_REQUEST_ERROR" });
    expect(await eventsOf(id, "refund_failed")).toHaveLength(1);
    expect(await paymentOf(row.id)).toMatchObject({ refundedPaise: 0, status: "captured" });
    expect((await hook("refund.failed", { id: r!.razorpayRefundId, payment_id: rzp, amount: 50_000 })).body).toMatchObject({ note: "already_failed" });
    expect((await hook("refund.failed", { id: next("rfnd_"), payment_id: rzp, amount: 1 })).body).toMatchObject({ note: "unknown_refund" });
    expect((await hook("refund.failed", { id: next("rfnd_"), payment_id: next("pay_"), amount: 1 })).body).toMatchObject({ note: "unknown_payment" });
    expect((await getBookingForAdmin(finance, id)).payments![0]!.refundablePaise).toBe(409_900);
    warn.mockRestore();
  });

  it("a refund made in Razorpay's dashboard is recorded (no staff, no reason) and applied", async () => {
    const { id, row, rzp } = await paidOnline();
    const rid = next("rfnd_");
    expect((await processed(rid, rzp, 19_900)).body).toMatchObject({ outcome: "applied", note: "partial" });
    expect((await refundsOf(id))[0]).toMatchObject({ status: "processed", razorpayRefundId: rid, createdBy: null, reason: null, amountPaise: 19_900 });
    expect(await paymentOf(row.id)).toMatchObject({ refundedPaise: 19_900 });
    const [logged] = await db.select({ outcome: webhookEvents.outcome }).from(webhookEvents).where(eq(webhookEvents.entityId, rid));
    expect(logged?.outcome).toBe("applied");
  });

  it("paid twice (cash + online): refunding the online one keeps the booking paid and clears the flag", async () => {
    const id = await insertBooking();
    const { orderId } = await startOnlinePayment(c, id, deps);
    await recordPayment(m, id, "cash", 409_900);
    const paymentId = next("pay_");
    await confirmOnlinePayment(c, id, { orderId, paymentId, signature: hmacSha256Hex(SECRET, `${orderId}|${paymentId}`) }, deps);
    expect((await bookingOf(id)).flags).toContain("double_payment");
    const [online] = await db.select().from(payments).where(eq(payments.razorpayPaymentId, paymentId));
    const admin = await getBookingForAdmin(finance, id);
    expect(admin.payments!.map((p) => [p.method, p.refundablePaise])).toEqual([
      ["cash", 0],
      ["razorpay", 409_900],
    ]);
    const { id: refundRowId } = await startRefund(finance, { paymentId: online!.id, amountPaise: 409_900, reason: "Paid twice, cash kept" }, deps);
    const [r] = await db.select().from(refunds).where(eq(refunds.id, refundRowId));
    await processed(r!.razorpayRefundId!, paymentId, 409_900);
    expect(await bookingOf(id)).toMatchObject({ paymentStatus: "paid", flags: [] });
    expect((await getBookingForCustomer(c, id)).payment).toMatchObject({ method: "cash" });
  });

  it("who may refund what", async () => {
    const { row } = await paidOnline();
    const input = { paymentId: row.id, amountPaise: 100, reason: "Checking the rules" };
    const gaya = await createTestStaff("finance", ["Gaya"]);
    const opsManager = await createTestStaff("ops_manager", ["Begusarai"]);
    const opsAgent = await createTestStaff("ops_agent", ["Begusarai"]);
    created.push(gaya.userId, opsManager.userId, opsAgent.userId);
    await rejects(startRefund(gaya, input, deps), "NOT_FOUND");
    await rejects(startRefund(opsManager, input, deps), "FORBIDDEN");
    await rejects(startRefund(c, input, deps), "FORBIDDEN");
    await rejects(startRefund(m, input, deps), "FORBIDDEN");
    await rejects(startRefund(finance, input, { provider: null }), "PAYMENTS_OFF");
    await rejects(startRefund(finance, { ...input, reason: "no" }, deps), "VALIDATION");
    await rejects(startRefund(finance, { ...input, amountPaise: 99 }, deps), "VALIDATION"); // Razorpay's minimum is ₹1
    await rejects(startRefund(finance, { ...input, paymentId: uuidv7() }, deps), "NOT_FOUND");
    // Cash is given back outside the app.
    const cashBooking = await insertBooking();
    await recordPayment(m, cashBooking, "cash", 409_900);
    const [cash] = await db.select().from(payments).where(eq(payments.bookingId, cashBooking));
    await rejects(startRefund(finance, { ...input, paymentId: cash!.id }, deps), "NOT_ALLOWED");
    expect(refundCalls).toHaveLength(0);
    // An ops manager sees payments (no refund form); an ops agent doesn't.
    expect((await getBookingForAdmin(opsManager, cashBooking)).payments).toHaveLength(1);
    expect((await getBookingForAdmin(opsAgent, cashBooking)).payments).toBeNull();
  });
});

describe("late-cancel fee (06 §7)", () => {
  const cancelled = (fee = 4_900) =>
    insertBooking({ status: "cancelled", cancelledBy: "customer", cancelledAt: new Date(), completedAt: null, approvedEstimatePaise: null, cancellationFeePaise: fee, totalDuePaise: fee });

  it("setting off: paid online on the cancelled booking — invoice with the one line, technician not told", async () => {
    await carryOn(false);
    const id = await cancelled();
    const { orderId, amountPaise } = await startOnlinePayment(c, id, deps);
    expect(amountPaise).toBe(4_900);
    const paymentId = next("pay_");
    expect(await confirmOnlinePayment(c, id, { orderId, paymentId, signature: hmacSha256Hex(SECRET, `${orderId}|${paymentId}`) }, deps)).toEqual({ paid: true, repeat: false });
    expect((await bookingOf(id)).paymentStatus).toBe("paid");
    const [invoice] = await db.select().from(invoices).where(eq(invoices.bookingId, id));
    expect(invoice!.details.lines).toEqual([{ kind: "late_cancel", label: null, text: null, amount_paise: 4_900 }]);
    expect(await noticesOf(id, m.userId)).not.toContain("payment_received");
    await rejects(startOnlinePayment(c, id, deps), "ALREADY_PAID");
  });

  it("setting on: not payable online; the next booking carries it once; cancelling that keeps it; staff can't waive it any more", async () => {
    await carryOn(true);
    const old = await cancelled();
    await rejects(startOnlinePayment(c, old, deps), "INVALID_TRANSITION");
    expect(await owedLateFeeOf(c)).toEqual({ totalPaise: 4_900, count: 1 });

    const first = await createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: DAY, timeSlot: "12_15", issueTags: ["Not cooling"] });
    const nb = await bookingOf(first.id);
    expect(nb).toMatchObject({ cancellationFeePaise: 4_900, totalDuePaise: nb.inspectionFeePaise + 4_900 });
    expect((await bookingOf(old)).feeCarriedTo).toBe(first.id);
    const [carried] = await eventsOf(old, "fee_carried");
    expect(carried!.payload).toMatchObject({ toBookingId: first.id, toCode: nb.code, amountPaise: 4_900 });
    expect((await eventsOf(first.id, "created"))[0]!.payload).toMatchObject({ carriedFeePaise: 4_900 });
    expect(await owedLateFeeOf(c)).toEqual({ totalPaise: 0, count: 0 });
    expect((await getBookingForCustomer(c, old)).feeCarriedTo).toEqual({ id: first.id, code: nb.code });
    await rejects(waiveCancellationFee(finance, { bookingId: old, reason: "Too late to waive it" }), "NOT_ALLOWED");

    // Cancelled while pending (free): the carried fee stays on it and moves on again.
    await cancelBooking(c, first.id);
    expect(await bookingOf(first.id)).toMatchObject({ status: "cancelled", cancellationFeePaise: 4_900, totalDuePaise: 4_900 });
    const second = await createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: DAY, timeSlot: "15_18", issueTags: ["Not cooling"] });
    expect((await bookingOf(second.id)).cancellationFeePaise).toBe(4_900);
    expect((await bookingOf(first.id)).feeCarriedTo).toBe(second.id);
    // A later booking carries nothing more.
    const third = await createBooking(c, { categoryId: acId, addressId: c.addressId, scheduledDate: addDays(DAY, 1), timeSlot: "09_12", issueTags: ["Not cooling"] });
    expect((await bookingOf(third.id)).cancellationFeePaise).toBe(0);
    await cancelBooking(c, second.id);
    await cancelBooking(c, third.id);
    await carryOn(false);
  });

  it("waive: finance drops an unpaid fee with a reason; not twice, not another city, not ops", async () => {
    await carryOn(false);
    const id = await cancelled();
    const gaya = await createTestStaff("finance", ["Gaya"]);
    const ops = await createTestStaff("ops_agent");
    created.push(gaya.userId, ops.userId);
    await rejects(waiveCancellationFee(gaya, { bookingId: id, reason: "Not my city to waive" }), "NOT_FOUND");
    await rejects(waiveCancellationFee(ops, { bookingId: id, reason: "No refund permission" }), "FORBIDDEN");
    await rejects(waiveCancellationFee(finance, { bookingId: id, reason: "no" }), "VALIDATION");
    await waiveCancellationFee(finance, { bookingId: id, reason: "Called before the technician left" });
    expect(await bookingOf(id)).toMatchObject({ cancellationFeePaise: 0, totalDuePaise: 0, paymentStatus: "unpaid" });
    const [event] = await eventsOf(id, "fee_waived");
    expect(event!.payload).toMatchObject({ amountPaise: 4_900, reason: "Called before the technician left" });
    const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.targetId, id), eq(adminAuditLog.action, "booking.fee_waive")));
    expect(audit).toBeDefined();
    await rejects(waiveCancellationFee(finance, { bookingId: id, reason: "Second time around" }), "NOT_ALLOWED");
    await rejects(startOnlinePayment(c, id, deps), "INVALID_TRANSITION");
    // A completed booking has no fee to waive.
    await rejects(waiveCancellationFee(finance, { bookingId: await insertBooking(), reason: "Not cancelled at all" }), "NOT_ALLOWED");
  });
});
