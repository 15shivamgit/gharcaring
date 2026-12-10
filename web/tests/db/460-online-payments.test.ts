import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookingOtps, bookings, notifications, payments } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { completeJob, recordPayment } from "@/lib/services/jobs";
import { confirmOnlinePayment, ORDER_REUSE_MS, startOnlinePayment } from "@/lib/services/online-payments";
import type { Order, PaymentsProvider, PaymentsResult } from "@/lib/payments/provider";
import { hmacSha256Hex, verifyPaymentSignature, type CheckoutResult } from "@/lib/payments/signature";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P7-T02 (05 §6.2, 06 §2): "Customer pays online" when completing, the order from the amount in
// the database, the signed Checkout result, tampering, a repeat, and cash meanwhile.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const SECRET = "e2eKeySecret0123456789";
const KEY_ID = "rzp_test_DbTest123456";

let acId: string;
let fee: number;
let m: Actor;
let c: Actor & { phone: string };
let other: Actor;
let seq = 0;

/** A Razorpay stand-in: orders echo the amount asked for; signatures are real HMACs with SECRET. */
function fakeProvider(over: { createOrder?: PaymentsProvider["createOrder"] } = {}) {
  const orders: { bookingId: string; amountPaise: number }[] = [];
  const provider: PaymentsProvider = {
    name: "razorpay",
    mode: "test",
    keyId: KEY_ID,
    webhooksOn: false,
    createOrder:
      over.createOrder ??
      (async ({ bookingId, amountPaise }): Promise<PaymentsResult<Order>> => {
        orders.push({ bookingId, amountPaise });
        return { ok: true, value: { orderId: `order_Db${String(++seq).padStart(10, "0")}`, amountPaise, currency: "INR" } };
      }),
    verifyPayment: (input) => verifyPaymentSignature(input, SECRET),
    verifyWebhook: () => false,
    refund: async () => ({ ok: false, error: "unused" }),
  };
  return { provider, orders };
}

/** What Checkout hands back for a real payment of `orderId`. */
const paid = (orderId: string, paymentId = `pay_Db${String(++seq).padStart(10, "0")}`): CheckoutResult => ({
  orderId,
  paymentId,
  signature: hmacSha256Hex(SECRET, `${orderId}|${paymentId}`),
});

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function bookingAt(status: BookingStatus, totalDuePaise = 409_900, customer: Actor = c) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: customer.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    approvedEstimatePaise: totalDuePaise > fee ? totalDuePaise - fee : null,
    totalDuePaise,
    completedAt: status === "completed" ? new Date() : null,
    createdBy: customer.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

const bookingOf = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const paymentsOf = (id: string) => db.select().from(payments).where(eq(payments.bookingId, id)).orderBy(payments.id);
const eventsOf = async (id: string, event: string) => db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.event, event)));
const noticesOf = async (id: string) => (await db.select().from(notifications).where(eq(notifications.bookingId, id))).map((n) => `${n.userId === c.userId ? "customer" : n.userId === m.userId ? "mechanic" : n.userId}:${n.type}`).sort();
const keysOn = () => {
  vi.stubEnv("RAZORPAY_KEY_ID", KEY_ID);
  vi.stubEnv("RAZORPAY_KEY_SECRET", SECRET);
};

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  m = await createTestMechanic("approved", [acId]);
  c = await createTestUser("customer");
  other = await createTestUser("customer");
  created.push(m.userId, c.userId, other.userId);
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("completeJob: Customer pays online", () => {
  it("completes unpaid with no payment row; the customer is asked to pay", async () => {
    keysOn();
    const id = await bookingAt("in_repair");
    const done = await completeJob(m, id, "razorpay", 409_900);
    expect(done).toEqual({ id, status: "completed", paymentId: null, method: "razorpay", amountPaise: 409_900, paidTo: "company" });
    const b = await bookingOf(id);
    expect(b).toMatchObject({ status: "completed", paymentStatus: "unpaid" });
    expect(b.completedAt).not.toBeNull();
    expect(await paymentsOf(id)).toEqual([]);
    expect((await eventsOf(id, "completed"))[0]?.payload).toEqual({ method: "razorpay", amountPaise: 409_900, paidTo: "company" });
    expect(await noticesOf(id)).toEqual(["customer:payment_due"]);
  });

  it("needs online payments on and the right amount; recordPayment never takes it", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    const id = await bookingAt("in_repair");
    await rejects(completeJob(m, id, "razorpay", 409_900), "PAYMENTS_OFF");
    keysOn();
    await rejects(completeJob(m, id, "razorpay", 100), "PAYMENT_MISMATCH");
    await rejects(completeJob(m, id, "razorpay", "409900"), "VALIDATION");
    await rejects(completeJob(c, id, "razorpay", 409_900), "FORBIDDEN");
    expect((await bookingOf(id)).status).toBe("in_repair");

    const unpaid = await bookingAt("completed");
    await rejects(recordPayment(m, unpaid, "razorpay", 409_900), "VALIDATION");
  });

  it("the technician may still take cash after choosing online", async () => {
    keysOn();
    const id = await bookingAt("in_repair");
    await completeJob(m, id, "razorpay", 409_900);
    await recordPayment(m, id, "cash", 409_900);
    expect((await bookingOf(id)).paymentStatus).toBe("paid");
  });
});

describe("startOnlinePayment", () => {
  it("makes the order from the amount in the database and saves it as `created`", async () => {
    const { provider, orders } = fakeProvider();
    const id = await bookingAt("completed", 409_900);
    const start = await startOnlinePayment(c, id, { provider });
    const b = await bookingOf(id);
    expect(orders).toEqual([{ bookingId: id, amountPaise: 409_900 }]);
    expect(start).toEqual({ keyId: KEY_ID, orderId: start.orderId, amountPaise: 409_900, currency: "INR", bookingCode: b.code, name: "", phone: c.phone });
    expect(await paymentsOf(id)).toEqual([
      expect.objectContaining({ amountPaise: 409_900, method: "razorpay", status: "created", paidTo: "company", razorpayOrderId: start.orderId, razorpayPaymentId: null, capturedAt: null, collectedBy: null }),
    ]);
  });

  it("a second tap reuses the order; a stale one or a changed total gets a new order", async () => {
    const { provider, orders } = fakeProvider();
    const id = await bookingAt("completed", 250_000);
    const now = new Date();
    const first = await startOnlinePayment(c, id, { provider, now });
    const again = await startOnlinePayment(c, id, { provider, now: new Date(now.getTime() + 60_000) });
    expect(again.orderId).toBe(first.orderId);
    expect(orders).toHaveLength(1);

    const later = await startOnlinePayment(c, id, { provider, now: new Date(now.getTime() + ORDER_REUSE_MS + 1000) });
    expect(later.orderId).not.toBe(first.orderId);

    await db.update(bookings).set({ totalDuePaise: 260_000 }).where(eq(bookings.id, id));
    const changed = await startOnlinePayment(c, id, { provider, now: new Date(now.getTime() + ORDER_REUSE_MS + 2000) });
    expect(changed.amountPaise).toBe(260_000);
    expect(orders.map((o) => o.amountPaise)).toEqual([250_000, 250_000, 260_000]);
  });

  it("only the customer's own completed, unpaid booking, while payments are on", async () => {
    const { provider, orders } = fakeProvider();
    const id = await bookingAt("completed");
    await rejects(startOnlinePayment(m, id, { provider }), "FORBIDDEN");
    await rejects(startOnlinePayment(other, id, { provider }), "NOT_FOUND");
    await rejects(startOnlinePayment(c, uuidv7(), { provider }), "NOT_FOUND");
    await rejects(startOnlinePayment(c, id, { provider: null }), "PAYMENTS_OFF");
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    await rejects(startOnlinePayment(c, id), "PAYMENTS_OFF");
    await rejects(startOnlinePayment(c, await bookingAt("in_repair"), { provider }), "INVALID_TRANSITION");
    const cash = await bookingAt("completed");
    await db.update(bookings).set({ paymentStatus: "paid" }).where(eq(bookings.id, cash));
    await rejects(startOnlinePayment(c, cash, { provider }), "ALREADY_PAID");
    await rejects(startOnlinePayment(c, await bookingAt("completed", 50), { provider }), "VALIDATION");
    expect(orders).toEqual([]);
  });

  it("Razorpay down: PAYMENT_PROVIDER_ERROR and no row", async () => {
    const { provider } = fakeProvider({ createOrder: async () => ({ ok: false, error: "timeout" }) });
    const id = await bookingAt("completed");
    await rejects(startOnlinePayment(c, id, { provider }), "PAYMENT_PROVIDER_ERROR");
    expect(await paymentsOf(id)).toEqual([]);
  });

  it("paid in cash or re-priced while the order was being made: refused, no row", async () => {
    const id = await bookingAt("completed");
    const cashMeanwhile = fakeProvider({
      createOrder: async ({ amountPaise }) => {
        await recordPayment(m, id, "cash", amountPaise);
        return { ok: true, value: { orderId: "order_DbCashMeanwhile1", amountPaise, currency: "INR" } };
      },
    });
    await rejects(startOnlinePayment(c, id, { provider: cashMeanwhile.provider }), "ALREADY_PAID");
    expect((await paymentsOf(id)).map((p) => p.method)).toEqual(["cash"]);

    const priced = await bookingAt("completed");
    const reprice = fakeProvider({
      createOrder: async ({ amountPaise }) => {
        await db.update(bookings).set({ totalDuePaise: amountPaise + 100 }).where(eq(bookings.id, priced));
        return { ok: true, value: { orderId: "order_DbRepricedMean1", amountPaise, currency: "INR" } };
      },
    });
    await rejects(startOnlinePayment(c, priced, { provider: reprice.provider }), "PAYMENT_MISMATCH");
    expect(await paymentsOf(priced)).toEqual([]);
  });
});

describe("confirmOnlinePayment", () => {
  it("a signed result marks the order captured and the booking paid; the technician is told", async () => {
    keysOn(); // completeJob's check
    const { provider } = fakeProvider();
    const id = await bookingAt("in_repair", 409_900);
    await completeJob(m, id, "razorpay", 409_900);
    const { orderId } = await startOnlinePayment(c, id, { provider });
    const result = paid(orderId);
    const at = new Date(Date.now() + 5 * 60_000);
    expect(await confirmOnlinePayment(c, id, result, { provider, now: at })).toEqual({ paid: true, repeat: false });

    const [row] = await paymentsOf(id);
    expect(row).toMatchObject({ status: "captured", razorpayPaymentId: result.paymentId, raw: { source: "checkout" } });
    expect(row!.capturedAt?.getTime()).toBe(at.getTime());
    expect((await bookingOf(id)).paymentStatus).toBe("paid");
    const [event] = await eventsOf(id, "payment_recorded");
    expect(event).toMatchObject({ actorType: "customer", actorId: c.userId, payload: { paymentId: row!.id, method: "razorpay", amountPaise: 409_900, paidTo: "company" } });
    expect(await noticesOf(id)).toEqual(["customer:payment_due", "mechanic:payment_received"]);
    // The receipt: paid online, at the time it was received.
    const view = await getBookingForCustomer(c, id);
    expect(view.payment).toMatchObject({ amountPaise: 409_900, method: "razorpay", paidTo: "company" });
    expect(view.payment!.createdAt.getTime()).toBe(at.getTime());

    // The same answer again (a retry, or the webhook's twin later): nothing changes.
    expect(await confirmOnlinePayment(c, id, result, { provider })).toEqual({ paid: true, repeat: true });
    expect(await eventsOf(id, "payment_recorded")).toHaveLength(1);
    // Another payment id on the same, already-paid order: refused.
    await rejects(confirmOnlinePayment(c, id, paid(orderId), { provider }), "PAYMENT_INVALID");
  });

  it("tampering fails verification and leaves the booking unpaid", async () => {
    const { provider } = fakeProvider();
    const id = await bookingAt("completed", 409_900);
    const { orderId } = await startOnlinePayment(c, id, { provider });
    const good = paid(orderId);

    // A cheap order of another booking (₹1), really paid and signed: not this bill.
    const cheap = await bookingAt("completed", 100);
    const cheapOrder = (await startOnlinePayment(c, cheap, { provider })).orderId;
    await rejects(confirmOnlinePayment(c, id, paid(cheapOrder), { provider }), "PAYMENT_INVALID");
    // Changed ids or signature: the HMAC no longer matches.
    await rejects(confirmOnlinePayment(c, id, { ...good, paymentId: "pay_DbSomeoneElse01" }, { provider }), "PAYMENT_INVALID");
    await rejects(confirmOnlinePayment(c, id, { ...good, orderId: cheapOrder }, { provider }), "PAYMENT_INVALID");
    await rejects(confirmOnlinePayment(c, id, { ...good, signature: hmacSha256Hex("wrong-secret", `${orderId}|${good.paymentId}`) }, { provider }), "PAYMENT_INVALID");
    // An order id that was never ours, correctly signed with the key (e.g. made in the dashboard).
    await rejects(confirmOnlinePayment(c, id, paid("order_DbNotOurs000001"), { provider }), "PAYMENT_INVALID");
    // Junk, wrong person, payments off.
    await rejects(confirmOnlinePayment(c, id, { ...good, signature: "zz" }, { provider }), "VALIDATION");
    await rejects(confirmOnlinePayment(c, id, null, { provider }), "VALIDATION");
    await rejects(confirmOnlinePayment(other, id, good, { provider }), "NOT_FOUND");
    await rejects(confirmOnlinePayment(m, id, good, { provider }), "FORBIDDEN");
    await rejects(confirmOnlinePayment(c, id, good, { provider: null }), "PAYMENTS_OFF");

    expect((await bookingOf(id)).paymentStatus).toBe("unpaid");
    expect((await paymentsOf(id)).map((p) => p.status)).toEqual(["created"]);
    expect(await eventsOf(id, "payment_recorded")).toEqual([]);
    // The real one still works.
    expect(await confirmOnlinePayment(c, id, good, { provider })).toEqual({ paid: true, repeat: false });
  });

  it("a payment id already used on another order is refused", async () => {
    const { provider } = fakeProvider();
    const a = await bookingAt("completed");
    const b = await bookingAt("completed");
    const first = paid((await startOnlinePayment(c, a, { provider })).orderId);
    await confirmOnlinePayment(c, a, first, { provider });
    const orderB = (await startOnlinePayment(c, b, { provider })).orderId;
    await rejects(confirmOnlinePayment(c, b, paid(orderB, first.paymentId), { provider }), "PAYMENT_INVALID");
    expect((await bookingOf(b)).paymentStatus).toBe("unpaid");
  });

  it("cash recorded while the customer paid online: both kept, the booking flagged for a refund", async () => {
    const { provider } = fakeProvider();
    const id = await bookingAt("completed", 409_900);
    const { orderId } = await startOnlinePayment(c, id, { provider });
    await recordPayment(m, id, "cash", 409_900);
    expect(await confirmOnlinePayment(c, id, paid(orderId), { provider })).toEqual({ paid: false, repeat: false });
    expect((await paymentsOf(id)).map((p) => `${p.method}:${p.status}`).sort()).toEqual(["cash:captured", "razorpay:captured"]);
    expect((await bookingOf(id)).flags).toEqual(["double_payment"]);
    const [flagged] = await eventsOf(id, "flagged");
    expect(flagged?.payload).toMatchObject({ flag: "double_payment", amountPaise: 409_900 });
    expect(await eventsOf(id, "payment_recorded")).toHaveLength(1); // the cash one
  });

  it("an order for an old total (staff changed it since): money kept, flagged, still unpaid", async () => {
    const { provider } = fakeProvider();
    const id = await bookingAt("completed", 300_000);
    const { orderId } = await startOnlinePayment(c, id, { provider });
    await db.update(bookings).set({ totalDuePaise: 320_000 }).where(eq(bookings.id, id));
    expect(await confirmOnlinePayment(c, id, paid(orderId), { provider })).toEqual({ paid: false, repeat: false });
    const b = await bookingOf(id);
    expect(b).toMatchObject({ paymentStatus: "unpaid", flags: ["payment_mismatch"] });
    expect((await eventsOf(id, "flagged"))[0]?.payload).toMatchObject({ flag: "payment_mismatch", amountPaise: 300_000, totalDuePaise: 320_000 });
  });
});
