import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { addresses, adminAuditLog, customerPlans, plans, profiles, serviceCategories, webhookEvents } from "@/lib/db/schema";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getOwnPlan, listActivePlans, listOwnPlans, listPlansForCustomer } from "@/lib/data/plans";
import { savePlan } from "@/lib/services/plans";
import { confirmPlanPurchase, sellPlan, startPlanPurchase } from "@/lib/services/plan-purchases";
import { handleRazorpayWebhook } from "@/lib/services/payment-webhooks";
import { planEndsOn } from "@/lib/plans/purchase";
import type { Order, PaymentsProvider, PaymentsResult } from "@/lib/payments/provider";
import { hmacSha256Hex, verifyPaymentSignature, verifyWebhookSignature } from "@/lib/payments/signature";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P9-T08 (06 §18.2): buying a plan online (Checkout or only the webhook) and by phone — each check
// refuses with its error, a retry pays the same order, the terms are copied at purchase.

const db = requireDb();
const created: string[] = [];
const planIds: string[] = [];
const SECRET = "keySecretForPlanTests0001";
const HOOK = "webhook-secret-for-plan-tests";
const TAG = uuidv7().replace(/-/g, "").slice(-6);
const ULAO = { lat: 25.4182, lng: 86.1272 };
const FAR = { lat: 12.9716, lng: 77.5946 }; // no service area there

let seq = 0;
const next = (prefix: string) => `${prefix}Pl${Date.now().toString(36)}${String(++seq).padStart(4, "0")}`;
const orders: { bookingId: string; refKey: string | undefined }[] = [];
const provider: PaymentsProvider = {
  name: "razorpay",
  mode: "test",
  keyId: "rzp_test_Plans12345678",
  webhooksOn: true,
  createOrder: async ({ bookingId, amountPaise, refKey }): Promise<PaymentsResult<Order>> => {
    orders.push({ bookingId, refKey });
    return { ok: true, value: { orderId: next("order_"), amountPaise, currency: "INR" } };
  },
  verifyPayment: (input) => verifyPaymentSignature(input, SECRET),
  verifyWebhook: (raw, signature) => verifyWebhookSignature(raw, signature, HOOK),
  refund: async () => ({ ok: false, error: "unused" }),
};
const deps = { provider };
const signed = (orderId: string, paymentId = next("pay_")) => ({ orderId, paymentId, signature: hmacSha256Hex(SECRET, `${orderId}|${paymentId}`) });
function captured(orderId: string, amount: number, paymentId = next("pay_")) {
  const body = JSON.stringify({
    entity: "event",
    event: "payment.captured",
    payload: { payment: { entity: { id: paymentId, amount, currency: "INR", status: "captured", method: "upi", order_id: orderId } } },
  });
  return { body, signature: hmacSha256Hex(HOOK, body), eventId: next("evt_"), paymentId };
}
const failed = (orderId: string) => {
  const body = JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: next("pay_"), amount: 100, currency: "INR", status: "failed", order_id: orderId, error_code: "BAD_REQUEST_ERROR" } } } });
  return { body, signature: hmacSha256Hex(HOOK, body), eventId: next("evt_") };
};
const send = (s: { body: string; signature: string; eventId: string }) => handleRazorpayWebhook(s.body, { signature: s.signature, eventId: s.eventId }, { provider });

async function rejects(p: Promise<unknown>, want: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === want);
}

let acId: string;
let roId: string;
let manager: Actor;
let agent: Actor;
let financeStaff: Actor;
let acPlan: string;
let roPlan: string;
let offPlan: string;

type Customer = Actor & { home: string; far: string };
async function customer(): Promise<Customer> {
  const user = await createTestUser("customer");
  created.push(user.userId);
  const home = await createAddress(user, { label: "Home", line1: "Ward 7", area: "Ulao", city: "Begusarai", pincode: "851134", ...ULAO });
  const far = await createAddress(user, { label: "Far", line1: "MG Road", area: "Centre", city: "Begusarai", pincode: "851101", ...FAR });
  return { ...user, home: home.id, far: far.id };
}
const row = async (id: string) => (await db.select().from(customerPlans).where(eq(customerPlans.id, id)))[0]!;

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  roId = (await getActiveCategoryBySlug("ro-service"))!.id;
  manager = await createTestStaff("ops_manager");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  financeStaff = await createTestStaff("finance");
  created.push(manager.userId, agent.userId, financeStaff.userId);
  const make = async (name: string, categoryId: string, active: boolean, pricePaise = 34_900) => {
    const { id } = await savePlan(manager, null, {
      nameEn: `${name} ${TAG}`,
      nameHi: `${name} ${TAG}`,
      summaryEn: "",
      summaryHi: "",
      categoryId,
      visits: 2,
      months: 12,
      pricePaise,
      technicianPayPaise: 10_000,
      sortOrder: 900,
      active,
    });
    planIds.push(id);
    return id;
  };
  acPlan = await make("AC test", acId, true);
  roPlan = await make("RO test", roId, true, 29_900);
  offPlan = await make("Off test", acId, false);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await db.delete(customerPlans).where(inArray(customerPlans.planId, planIds));
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, planIds));
  await db.delete(plans).where(inArray(plans.id, planIds));
  await closeDb();
});

describe("buying a plan online (startPlanPurchase + confirmPlanPurchase)", () => {
  it("pays through Checkout: the terms are copied, active from today, a retry reuses the order, a repeat changes nothing", async () => {
    const c = await customer();
    const start = await startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps);
    expect(start).toMatchObject({ keyId: provider.keyId, amountPaise: 34_900, currency: "INR", receiptNo: expect.stringMatching(/^GCP-[0-9A-F]{8}$/) });
    expect(orders.at(-1)).toEqual({ bookingId: start.customerPlanId, refKey: "customer_plan_id" });
    expect(await row(start.customerPlanId)).toMatchObject({ status: "pending", method: "razorpay", razorpayOrderId: start.orderId, pricePaise: 34_900, visits: 2, months: 12, categoryId: acId });
    // A second tap pays the same order.
    const again = await startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps);
    expect(again).toMatchObject({ customerPlanId: start.customerPlanId, orderId: start.orderId });
    // On the list as "Payment not finished" (for 24 h).
    expect((await listOwnPlans(c)).map((r) => r.plan.status)).toEqual(["pending"]);

    const pay = signed(start.orderId);
    expect(await confirmPlanPurchase(c, start.customerPlanId, pay, deps)).toEqual({ id: start.customerPlanId, repeat: false, refundDue: false });
    const today = todayIST();
    const paid = await row(start.customerPlanId);
    expect(paid).toMatchObject({ status: "active", razorpayPaymentId: pay.paymentId, startsOn: today, endsOn: planEndsOn(today, 12), visitsUsed: 0 });
    expect(paid.paidAt).toBeInstanceOf(Date);
    expect(await confirmPlanPurchase(c, start.customerPlanId, pay, deps)).toEqual({ id: start.customerPlanId, repeat: true, refundDue: false });
    await rejects(confirmPlanPurchase(c, start.customerPlanId, signed(start.orderId), deps), "PAYMENT_INVALID");

    // Staff later change the plan: the buyer keeps what they paid for.
    await db.update(plans).set({ pricePaise: 39_900 }).where(eq(plans.id, acPlan));
    expect((await getOwnPlan(c, start.customerPlanId)).plan.pricePaise).toBe(34_900);
    await db.update(plans).set({ pricePaise: 34_900 }).where(eq(plans.id, acPlan));

    const mine = await listOwnPlans(c);
    expect(mine.map((r) => r.plan.id)).toEqual([start.customerPlanId]);
    expect(mine[0]).toMatchObject({ addressLabel: "Home", addressCity: "Begusarai" });
    // One active plan per service per home; another service there is fine.
    await rejects(startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps), "PLAN_ACTIVE");
    await startPlanPurchase(c, { planId: roPlan, addressId: c.home }, deps);
  });

  it("only the webhook heard: payment.captured activates the purchase once; failures and odd orders change nothing", async () => {
    const c = await customer();
    const start = await startPlanPurchase(c, { planId: roPlan, addressId: c.home }, deps);
    expect((await send(failed(start.orderId))).body).toMatchObject({ outcome: "ignored", note: "plan_payment_failed" });
    expect((await row(start.customerPlanId)).status).toBe("pending");
    expect((await send(captured(start.orderId, 100))).body).toMatchObject({ outcome: "ignored", note: "amount_mismatch" });

    const hook = captured(start.orderId, 29_900);
    expect((await send(hook)).body).toMatchObject({ outcome: "applied", note: "plan_paid" });
    expect(await row(start.customerPlanId)).toMatchObject({ status: "active", razorpayPaymentId: hook.paymentId, startsOn: todayIST() });
    const [event] = await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, hook.eventId));
    expect(event).toMatchObject({ outcome: "applied", bookingId: null, entityId: hook.paymentId });
    // The same event again, the same payment in another event, a second payment on the paid order.
    expect((await send(hook)).body).toMatchObject({ duplicate: true });
    expect((await send({ ...captured(start.orderId, 29_900, hook.paymentId) })).body).toMatchObject({ note: "already_captured" });
    expect((await send(captured(start.orderId, 29_900))).body).toMatchObject({ note: "plan_already_paid" });
    // Checkout's answer arriving after the webhook: the same payment is a repeat.
    expect(await confirmPlanPurchase(c, start.customerPlanId, signed(start.orderId, hook.paymentId), deps)).toEqual({ id: start.customerPlanId, repeat: true, refundDue: false });

    // A payment id already used elsewhere is not taken twice.
    const other = await startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps);
    expect((await send(captured(other.orderId, 34_900, hook.paymentId))).body).toMatchObject({ note: "payment_id_used" });
    await rejects(confirmPlanPurchase(c, other.customerPlanId, signed(other.orderId, hook.paymentId), deps), "PAYMENT_INVALID");
    expect((await row(other.customerPlanId)).status).toBe("pending");
    // An order nobody has.
    expect((await send(captured(next("order_"), 100))).body).toMatchObject({ note: "unknown_order" });
    expect((await send(failed(next("order_")))).body).toMatchObject({ note: "unknown_order" });
  });

  it("each check refuses with its error", async () => {
    const c = await customer();
    const someone = await customer();
    await rejects(startPlanPurchase(manager, { planId: acPlan, addressId: c.home }, deps), "FORBIDDEN");
    await rejects(startPlanPurchase(c, { planId: acPlan, addressId: c.home }, { provider: null }), "PAYMENTS_OFF");
    await rejects(startPlanPurchase(c, { planId: offPlan, addressId: c.home }, deps), "NOT_FOUND");
    await rejects(startPlanPurchase(c, { planId: uuidv7(), addressId: c.home }, deps), "NOT_FOUND");
    await rejects(startPlanPurchase(c, { planId: 7, addressId: c.home }, deps), "NOT_FOUND");
    await rejects(startPlanPurchase(c, { planId: acPlan, addressId: someone.home }, deps), "NOT_FOUND");
    await rejects(startPlanPurchase(c, { planId: acPlan, addressId: c.far }, deps), "AREA_NOT_SERVICEABLE");
    await rejects(
      startPlanPurchase(c, { planId: acPlan, addressId: c.home }, { provider: { ...provider, createOrder: async () => ({ ok: false, error: "timeout" }) } }),
      "PAYMENT_PROVIDER_ERROR",
    );
    // The price changes while Razorpay makes the order.
    await rejects(
      startPlanPurchase(c, { planId: acPlan, addressId: c.home }, { provider: { ...provider, createOrder: async () => ({ ok: true, value: { orderId: next("order_"), amountPaise: 100, currency: "INR" } }) } }),
      "PAYMENT_MISMATCH",
    );
    await db.update(profiles).set({ isBlocked: true }).where(eq(profiles.id, c.userId));
    await rejects(startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps), "CUSTOMER_BLOCKED");
    await db.update(profiles).set({ isBlocked: false }).where(eq(profiles.id, c.userId));

    const start = await startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps);
    await rejects(confirmPlanPurchase(manager, start.customerPlanId, signed(start.orderId), deps), "FORBIDDEN");
    await rejects(confirmPlanPurchase(c, start.customerPlanId, signed(start.orderId), { provider: null }), "PAYMENTS_OFF");
    await rejects(confirmPlanPurchase(c, start.customerPlanId, { orderId: "x" }, deps), "VALIDATION");
    await rejects(confirmPlanPurchase(c, start.customerPlanId, { ...signed(start.orderId), signature: "b".repeat(64) }, deps), "PAYMENT_INVALID");
    await rejects(confirmPlanPurchase(c, "nope", signed(start.orderId), deps), "NOT_FOUND");
    await rejects(confirmPlanPurchase(someone, start.customerPlanId, signed(start.orderId), deps), "NOT_FOUND");
    await rejects(confirmPlanPurchase(c, start.customerPlanId, signed(next("order_")), deps), "PAYMENT_INVALID");
    await rejects(getOwnPlan(someone, start.customerPlanId), "NOT_FOUND");
    await rejects(getOwnPlan(c, "nope"), "NOT_FOUND");
    await rejects(listOwnPlans(manager), "FORBIDDEN");
    // An old open order (12 h) is not reused.
    await db.update(customerPlans).set({ createdAt: new Date(Date.now() - 13 * 3600_000) }).where(eq(customerPlans.id, start.customerPlanId));
    expect((await startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps)).customerPlanId).not.toBe(start.customerPlanId);
    // An unpaid purchase older than 24 h leaves My plans (its link still opens).
    await db.update(customerPlans).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(customerPlans.id, start.customerPlanId));
    expect((await listOwnPlans(c)).map((r) => r.plan.id)).not.toContain(start.customerPlanId);
    expect((await getOwnPlan(c, start.customerPlanId)).plan.status).toBe("pending");
    // A deleted address is not bought for.
    await db.update(addresses).set({ deletedAt: new Date() }).where(eq(addresses.id, c.home));
    await rejects(startPlanPurchase(c, { planId: roPlan, addressId: c.home }, deps), "NOT_FOUND");
    await rejects(sellPlan(agent, c.userId, { planId: roPlan, addressId: c.home, method: "cash" }), "NOT_FOUND");
  });

  it("an open order is reused only while the plan's terms are unchanged", async () => {
    const c = await customer();
    const first = await startPlanPurchase(c, { planId: roPlan, addressId: c.home }, deps);
    await db.update(plans).set({ technicianPayPaise: 9_000 }).where(eq(plans.id, roPlan));
    try {
      const second = await startPlanPurchase(c, { planId: roPlan, addressId: c.home }, deps);
      expect(second.customerPlanId).not.toBe(first.customerPlanId);
      expect(await row(second.customerPlanId)).toMatchObject({ status: "pending", technicianPayPaise: 9_000 });
    } finally {
      await db.update(plans).set({ technicianPayPaise: 10_000 }).where(eq(plans.id, roPlan));
    }
  });

  it("paid while another plan for the service became active there: cancelled, payment kept, refund due", async () => {
    // Checkout: a phone sale came first.
    const c = await customer();
    const start = await startPlanPurchase(c, { planId: acPlan, addressId: c.home }, deps);
    const sold = await sellPlan(agent, c.userId, { planId: acPlan, addressId: c.home, method: "cash" });
    const pay = signed(start.orderId);
    expect(await confirmPlanPurchase(c, start.customerPlanId, pay, deps)).toEqual({ id: start.customerPlanId, repeat: false, refundDue: true });
    const late = await row(start.customerPlanId);
    expect(late).toMatchObject({ status: "cancelled", razorpayPaymentId: pay.paymentId, startsOn: null, endsOn: null });
    expect(late.paidAt).toBeInstanceOf(Date);
    expect((await row(sold.id)).status).toBe("active");
    expect(await confirmPlanPurchase(c, start.customerPlanId, pay, deps)).toEqual({ id: start.customerPlanId, repeat: true, refundDue: true });
    // Staff see it on the customer page.
    expect((await listPlansForCustomer(agent, c.userId)).map((r) => r.plan.status).sort()).toEqual(["active", "cancelled"]);

    // Webhook: two open orders (the terms changed between them), the first paid in Checkout.
    const d = await customer();
    const a = await startPlanPurchase(d, { planId: roPlan, addressId: d.home }, deps);
    await db.update(plans).set({ technicianPayPaise: 9_000 }).where(eq(plans.id, roPlan));
    let b;
    try {
      b = await startPlanPurchase(d, { planId: roPlan, addressId: d.home }, deps);
    } finally {
      await db.update(plans).set({ technicianPayPaise: 10_000 }).where(eq(plans.id, roPlan));
    }
    expect(b.customerPlanId).not.toBe(a.customerPlanId);
    await confirmPlanPurchase(d, a.customerPlanId, signed(a.orderId), deps);
    const hook = captured(b.orderId, 29_900);
    expect((await send(hook)).body).toMatchObject({ outcome: "applied", note: "plan_refund_due" });
    expect(await row(b.customerPlanId)).toMatchObject({ status: "cancelled", razorpayPaymentId: hook.paymentId, startsOn: null });
    expect((await row(a.customerPlanId)).status).toBe("active");
  });
});

describe("selling a plan by phone (sellPlan)", () => {
  it("UPI with a reference or cash: active at once, audited, shown on the customer page", async () => {
    const c = await customer();
    const { id } = await sellPlan(agent, c.userId, { planId: acPlan, addressId: c.home, method: "upi", reference: "  UTR998877 " });
    expect(await row(id)).toMatchObject({ status: "active", method: "upi", reference: "UTR998877", soldBy: agent.userId, startsOn: todayIST(), razorpayOrderId: null });
    const [audit] = await db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id));
    expect(audit).toMatchObject({ action: "plan.sell", adminId: agent.userId });
    const cash = await sellPlan(manager, c.userId, { planId: roPlan, addressId: c.home, method: "cash", reference: "" });
    expect(await row(cash.id)).toMatchObject({ method: "cash", reference: null });
    await db.update(profiles).set({ fullName: "Plan Seller" }).where(eq(profiles.id, agent.userId));
    const list = await listPlansForCustomer(agent, c.userId);
    expect(list.map((r) => r.plan.id).sort()).toEqual([id, cash.id].sort());
    expect(list.find((r) => r.plan.id === id)!.soldByName).toBe("Plan Seller");
    expect(list.find((r) => r.plan.id === cash.id)!.soldByName).toBeNull();
    await rejects(sellPlan(agent, c.userId, { planId: acPlan, addressId: c.home, method: "cash" }), "PLAN_ACTIVE");
  });

  it("refuses: no permission, bad fields, not a customer, blocked, another city, plan off, far address", async () => {
    const c = await customer();
    const sale = { planId: acPlan, addressId: c.home, method: "cash" };
    await rejects(sellPlan(financeStaff, c.userId, sale), "FORBIDDEN");
    await rejects(listPlansForCustomer(c, c.userId), "FORBIDDEN");
    await rejects(listPlansForCustomer(financeStaff, agent.userId), "NOT_FOUND");
    await rejects(sellPlan(agent, c.userId, { ...sale, method: "card" }), "VALIDATION");
    await rejects(sellPlan(agent, c.userId, { ...sale, reference: "x".repeat(41) }), "VALIDATION");
    await rejects(sellPlan(agent, c.userId, null), "VALIDATION");
    await rejects(sellPlan(agent, "nope", sale), "NOT_FOUND");
    await rejects(sellPlan(agent, agent.userId, sale), "NOT_FOUND");
    await rejects(sellPlan(agent, c.userId, { ...sale, planId: offPlan }), "NOT_FOUND");
    await rejects(sellPlan(agent, c.userId, { ...sale, addressId: c.far }), "AREA_NOT_SERVICEABLE");
    const patna = await createTestStaff("ops_agent", ["Patna"]);
    created.push(patna.userId);
    await rejects(sellPlan(patna, c.userId, sale), "NOT_FOUND");
    await rejects(listPlansForCustomer(patna, c.userId), "NOT_FOUND");
    await db.update(profiles).set({ isBlocked: true }).where(eq(profiles.id, c.userId));
    await rejects(sellPlan(agent, c.userId, sale), "CUSTOMER_BLOCKED");
    // Blocked is said first, before the plan or area checks.
    await rejects(sellPlan(agent, c.userId, { ...sale, planId: offPlan }), "CUSTOMER_BLOCKED");
    await rejects(sellPlan(agent, c.userId, { ...sale, addressId: c.far }), "CUSTOMER_BLOCKED");
    // Another city's staff learn nothing about the customer (not even that they are blocked).
    await rejects(sellPlan(patna, c.userId, sale), "NOT_FOUND");
    // A deleted account is not sold to.
    await db.update(profiles).set({ isBlocked: false, deletedAt: new Date() }).where(eq(profiles.id, c.userId));
    await rejects(sellPlan(agent, c.userId, sale), "NOT_FOUND");
  });

  it("the plans on sale: active ones only, with their service", async () => {
    const list = await listActivePlans();
    const ids = list.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([acPlan, roPlan]));
    expect(ids).not.toContain(offPlan);
    expect(list.find((p) => p.id === acPlan)!.serviceEn.length).toBeGreaterThan(0);
  });

  it("a plan whose service is switched off is not listed or sold", async () => {
    const c = await customer();
    await db.update(serviceCategories).set({ isActive: false }).where(eq(serviceCategories.id, roId));
    try {
      expect((await listActivePlans()).map((p) => p.id)).not.toContain(roPlan);
      await rejects(startPlanPurchase(c, { planId: roPlan, addressId: c.home }, deps), "NOT_FOUND");
      await rejects(sellPlan(agent, c.userId, { planId: roPlan, addressId: c.home, method: "cash" }), "NOT_FOUND");
    } finally {
      await db.update(serviceCategories).set({ isActive: true }).where(eq(serviceCategories.id, roId));
    }
  });
});
