import "server-only";
import { z } from "zod";
import { and, desc, eq, gte, ne } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { addresses, customerPlans, payments, plans, profiles, serviceCategories, type Address, type CustomerPlan, type Plan } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { getPaymentsProvider, type PaymentsProvider } from "@/lib/payments/provider";
import { isAddressServed } from "@/lib/data/areas";
import { planEndsOn, planReceiptNo } from "@/lib/plans/purchase";
import { todayIST } from "@/lib/utils/dates";
import { ORDER_REUSE_MS } from "./online-payments";
import { writeAudit } from "./audit";

/*
 * Buying an AMC plan (P9-T08, 06 §18.2, ADR-041):
 *
 *   startPlanPurchase    a customer, an active plan, their own served address, no active plan for
 *                        that service there. Reuses a fresh `pending` purchase of the same plan,
 *                        address and price, else creates the Razorpay order (API call outside any
 *                        lock) and saves a `pending` row with the plan's terms copied.
 *   confirmPlanPurchase  Checkout's signed answer → the purchase is `active` (paid today, IST).
 *   activatePlanFromWebhook  the same, for `payment.captured` (the app was closed after paying).
 *   sellPlan             staff with `plan.sell` record a phone sale paid by UPI or cash: active at once.
 *
 * Activation locks the customer's profile row first (like sellPlan and createBooking), then checks
 * again that no other plan for that service is active at that home: one may have been sold by
 * phone or paid on another order meanwhile. Then the money is kept on record but the purchase is
 * `cancelled` ("refund due" for staff), never a second active plan.
 *
 * The browser sends ids only; every amount comes from the database.
 */

type Deps = { provider?: PaymentsProvider | null; now?: Date };

export type PlanCheckoutStart = {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: "INR";
  customerPlanId: string;
  receiptNo: string;
  /** Prefill for Checkout. */
  name: string;
  phone: string;
};

const checkoutInput = z.object({
  orderId: z.string().regex(/^order_[A-Za-z0-9]{8,32}$/),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]{8,32}$/),
  signature: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

const saleInput = z.object({
  planId: z.string().refine(isUuid),
  addressId: z.string().refine(isUuid),
  method: z.enum(["upi", "cash"]),
  reference: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().max(40))
    .optional()
    .transform((s) => s || null),
});

function requireProvider(provider: PaymentsProvider | null | undefined): PaymentsProvider {
  if (!provider) throw new AppError("PAYMENTS_OFF");
  return provider;
}

/** Another plan for this service is active at this home (a locking read inside a transaction: the latest rows, not the snapshot). */
async function activeHere(db: Tx | ReturnType<typeof requireDb>, where: { addressId: string; categoryId: string; except?: string }, today: string, lock: boolean): Promise<boolean> {
  const conditions = [
    eq(customerPlans.addressId, where.addressId),
    eq(customerPlans.categoryId, where.categoryId),
    eq(customerPlans.status, "active"),
    gte(customerPlans.endsOn, today),
    ...(where.except ? [ne(customerPlans.id, where.except)] : []),
  ];
  const query = db.select({ id: customerPlans.id }).from(customerPlans).where(and(...conditions)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return Boolean(row);
}

/**
 * The plan (active), the customer's live and served address, and no active plan for that service
 * there. `inScope` (staff) runs as soon as the address is known, before anything else is answered.
 */
async function checkBuyable(
  db: Tx | ReturnType<typeof requireDb>,
  customerId: string,
  planId: string,
  addressId: string,
  today: string,
  { lock = false, inScope, blocked = false }: { lock?: boolean; inScope?: (city: string) => boolean; blocked?: boolean } = {},
) {
  if (!isUuid(planId) || !isUuid(addressId)) throw new AppError("NOT_FOUND");
  const [address] = await db.select().from(addresses).where(eq(addresses.id, addressId)).limit(1);
  if (!address || address.userId !== customerId || address.deletedAt) throw new AppError("NOT_FOUND", "address");
  if (inScope && !inScope(address.city)) throw new AppError("NOT_FOUND", "address");
  // Before the plan's own checks: staff are told the customer is blocked, not something else.
  if (blocked) throw new AppError("CUSTOMER_BLOCKED");
  const [found] = await db
    .select({ plan: plans, serviceOn: serviceCategories.isActive })
    .from(plans)
    .innerJoin(serviceCategories, eq(serviceCategories.id, plans.categoryId))
    .where(eq(plans.id, planId))
    .limit(1);
  // A plan for a service that is switched off can't be booked, so it isn't sold either.
  if (!found?.plan.active || !found.serviceOn) throw new AppError("NOT_FOUND", "plan");
  const plan = found.plan;
  if (!(await isAddressServed(address, db))) throw new AppError("AREA_NOT_SERVICEABLE");
  if (await activeHere(db, { addressId: address.id, categoryId: plan.categoryId }, today, lock)) throw new AppError("PLAN_ACTIVE");
  return { plan, address };
}

/** The customer's profile row, locked: every plan activation and sale for them runs one at a time. */
async function lockProfile(tx: Tx, customerId: string) {
  const [row] = await tx
    .select({ role: profiles.role, isBlocked: profiles.isBlocked, deletedAt: profiles.deletedAt })
    .from(profiles)
    .where(eq(profiles.id, customerId))
    .for("update");
  return row;
}

/** Same terms as the plan has now (an open order is reused only then). */
const sameTerms = (row: Pick<CustomerPlan, "categoryId" | "nameEn" | "nameHi" | "visits" | "months" | "pricePaise" | "technicianPayPaise">, plan: Plan) =>
  row.categoryId === plan.categoryId &&
  row.nameEn === plan.nameEn &&
  row.nameHi === plan.nameHi &&
  row.visits === plan.visits &&
  row.months === plan.months &&
  row.pricePaise === plan.pricePaise &&
  row.technicianPayPaise === plan.technicianPayPaise;

/** The plan's terms, copied onto the purchase. */
const snapshot = (plan: Plan, address: Address, customerId: string) => ({
  customerId,
  planId: plan.id,
  addressId: address.id,
  categoryId: plan.categoryId,
  nameEn: plan.nameEn,
  nameHi: plan.nameHi,
  visits: plan.visits,
  months: plan.months,
  pricePaise: plan.pricePaise,
  technicianPayPaise: plan.technicianPayPaise,
});

/** Paid now: active from today (IST) to the same day `months` later. */
const paidTerms = (row: Pick<CustomerPlan, "months">, now: Date) => {
  const startsOn = todayIST(now);
  return { status: "active" as const, paidAt: now, startsOn, endsOn: planEndsOn(startsOn, row.months) };
};

/**
 * A pending purchase was paid (Checkout or webhook; its profile row is locked): active from today —
 * or, when another plan for that service became active at that home meanwhile, `cancelled` with
 * the payment kept on record for staff to refund (never two active plans).
 */
async function settle(tx: Tx, row: CustomerPlan, paymentId: string, now: Date): Promise<"active" | "refund_due"> {
  if (await activeHere(tx, { addressId: row.addressId, categoryId: row.categoryId, except: row.id }, todayIST(now), true)) {
    await tx.update(customerPlans).set({ status: "cancelled", paidAt: now, razorpayPaymentId: paymentId }).where(eq(customerPlans.id, row.id));
    console.warn("[plans] paid, but this home already has an active plan for the service — refund it in Razorpay", planReceiptNo(row.id));
    return "refund_due";
  }
  await tx
    .update(customerPlans)
    .set({ ...paidTerms(row, now), razorpayPaymentId: paymentId })
    .where(eq(customerPlans.id, row.id));
  return "active";
}

async function paymentIdUsed(tx: Tx, paymentId: string): Promise<boolean> {
  const [a] = await tx.select({ id: customerPlans.id }).from(customerPlans).where(eq(customerPlans.razorpayPaymentId, paymentId)).limit(1);
  if (a) return true;
  const [b] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.razorpayPaymentId, paymentId)).limit(1);
  return Boolean(b);
}

export async function startPlanPurchase(actor: Actor, input: { planId: unknown; addressId: unknown }, deps: Deps = {}): Promise<PlanCheckoutStart> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const provider = requireProvider("provider" in deps ? deps.provider : getPaymentsProvider());
  const now = deps.now ?? new Date();
  const today = todayIST(now);
  const planId = typeof input.planId === "string" ? input.planId : "";
  const addressId = typeof input.addressId === "string" ? input.addressId : "";
  const db = requireDb();

  const [me] = await db.select({ name: profiles.fullName, phone: profiles.phone, isBlocked: profiles.isBlocked }).from(profiles).where(eq(profiles.id, actor.userId)).limit(1);
  if (me?.isBlocked) throw new AppError("CUSTOMER_BLOCKED");
  const { plan, address } = await checkBuyable(db, actor.userId, planId, addressId, today);
  const answer = (customerPlanId: string, orderId: string): PlanCheckoutStart => ({
    keyId: provider.keyId,
    orderId,
    amountPaise: plan.pricePaise,
    currency: "INR",
    customerPlanId,
    receiptNo: planReceiptNo(customerPlanId),
    name: me?.name ?? "",
    phone: me?.phone ?? "",
  });

  // A second tap or a retry pays the same order.
  const [open] = await db
    .select()
    .from(customerPlans)
    .where(and(eq(customerPlans.customerId, actor.userId), eq(customerPlans.planId, plan.id), eq(customerPlans.addressId, address.id), eq(customerPlans.status, "pending")))
    .orderBy(desc(customerPlans.createdAt), desc(customerPlans.id))
    .limit(1);
  // Only while the plan's terms are unchanged: the buyer gets what the page showed them.
  if (open?.razorpayOrderId && sameTerms(open, plan) && now.getTime() - open.createdAt.getTime() < ORDER_REUSE_MS) return answer(open.id, open.razorpayOrderId);

  const id = uuidv7();
  const order = await provider.createOrder({ bookingId: id, amountPaise: plan.pricePaise, refKey: "customer_plan_id", notes: { plan: plan.nameEn } });
  if (!order.ok) {
    console.warn("[plans] order not created", order.error);
    throw new AppError("PAYMENT_PROVIDER_ERROR", order.error);
  }

  return withTxRetry(() =>
    db.transaction(async (tx) => {
      // The plan may have changed during the API call.
      const fresh = await checkBuyable(tx, actor.userId, plan.id, address.id, today);
      if (fresh.plan.pricePaise !== order.value.amountPaise) throw new AppError("PAYMENT_MISMATCH", "price changed");
      await tx.insert(customerPlans).values({ id, ...snapshot(fresh.plan, fresh.address, actor.userId), status: "pending", method: "razorpay", razorpayOrderId: order.value.orderId, createdAt: now });
      return answer(id, order.value.orderId);
    }),
  );
}

export type ConfirmedPlan = { id: string; repeat: boolean; /** Paid, but another plan for that service is active there: staff refund it. */ refundDue: boolean };

export async function confirmPlanPurchase(actor: Actor, customerPlanId: string, input: unknown, deps: Deps = {}): Promise<ConfirmedPlan> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const provider = requireProvider("provider" in deps ? deps.provider : getPaymentsProvider());
  const now = deps.now ?? new Date();
  const parsed = checkoutInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", "checkout result");
  const result = parsed.data;
  if (!provider.verifyPayment(result)) {
    console.warn("[plans] signature check failed");
    throw new AppError("PAYMENT_INVALID", "signature");
  }
  if (!isUuid(customerPlanId)) throw new AppError("NOT_FOUND");

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // The customer first (the lock every sale and activation for them takes), then the purchase.
      await lockProfile(tx, actor.userId);
      const [row] = await tx.select().from(customerPlans).where(eq(customerPlans.id, customerPlanId)).for("update");
      if (!row || row.customerId !== actor.userId) throw new AppError("NOT_FOUND");
      if (row.razorpayOrderId !== result.orderId) throw new AppError("PAYMENT_INVALID", "order not on this purchase");
      if (row.status !== "pending") {
        if (row.razorpayPaymentId === result.paymentId) return { id: row.id, repeat: true, refundDue: row.status === "cancelled" };
        throw new AppError("PAYMENT_INVALID", `purchase already ${row.status}`);
      }
      if (await paymentIdUsed(tx, result.paymentId)) throw new AppError("PAYMENT_INVALID", "payment id used");
      const state = await settle(tx, row, result.paymentId, now);
      return { id: row.id, repeat: false, refundDue: state === "refund_due" };
    }),
  );
}

/** What the webhook did with a payment on a plan order (05 §6.3). */
export type PlanWebhookResult = { found: false } | { found: true; outcome: "applied" | "ignored"; note: string };

/**
 * `payment.captured` for an order among the plan purchases, inside the webhook's transaction: a
 * pending purchase of that amount becomes active (or refund due, see settle); one already paid
 * with another payment is logged for the owner to refund.
 */
export async function activatePlanFromWebhook(tx: Tx, p: { id: string; orderId: string | null | undefined; amount: number; currency: string }, now: Date): Promise<PlanWebhookResult> {
  if (!p.orderId) return { found: false };
  const [found] = await tx.select({ id: customerPlans.id, customerId: customerPlans.customerId }).from(customerPlans).where(eq(customerPlans.razorpayOrderId, p.orderId)).limit(1);
  if (!found) return { found: false };
  // Same lock order as the Checkout confirm: the customer, then the purchase.
  await lockProfile(tx, found.customerId);
  const [row] = (await tx.select().from(customerPlans).where(eq(customerPlans.id, found.id)).for("update")) as [CustomerPlan];
  if (p.amount !== row.pricePaise || p.currency !== "INR") return { found: true, outcome: "ignored", note: "amount_mismatch" };
  if (row.status !== "pending") {
    if (row.razorpayPaymentId === p.id) return { found: true, outcome: "ignored", note: "already_captured" };
    console.warn("[plans] a second payment on a paid plan purchase — refund it in Razorpay", planReceiptNo(row.id));
    return { found: true, outcome: "ignored", note: "plan_already_paid" };
  }
  if (await paymentIdUsed(tx, p.id)) return { found: true, outcome: "ignored", note: "payment_id_used" };
  const state = await settle(tx, row, p.id, now);
  return { found: true, outcome: "applied", note: state === "active" ? "plan_paid" : "plan_refund_due" };
}

/** Is this order a plan purchase's? (`payment.failed` changes nothing for one.) */
export async function isPlanOrder(tx: Tx, orderId: string | null | undefined): Promise<boolean> {
  if (!orderId) return false;
  const [row] = await tx.select({ id: customerPlans.id }).from(customerPlans).where(eq(customerPlans.razorpayOrderId, orderId)).limit(1);
  return Boolean(row);
}

/** A phone sale: the customer paid staff by UPI or cash; the plan is active at once. */
export async function sellPlan(actor: Actor, customerId: string, input: unknown, deps: { now?: Date } = {}): Promise<{ id: string }> {
  if (!hasPermission(actor, "plan.sell")) throw new AppError("FORBIDDEN");
  const parsed = saleInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", String(parsed.error.issues[0]?.path[0] ?? "sale"));
  const sale = parsed.data;
  if (!isUuid(customerId)) throw new AppError("NOT_FOUND");
  const now = deps.now ?? new Date();
  const today = todayIST(now);

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // The customer's row first, locked (a deleted account is not sold to).
      const customer = await lockProfile(tx, customerId);
      if (customer?.role !== "customer" || customer.deletedAt) throw new AppError("NOT_FOUND");
      // Staff sell in their own cities: checked as soon as the address is read.
      const inScope = (city: string) => hasPermission(actor, "plan.sell", city);
      const { plan, address } = await checkBuyable(tx, customerId, sale.planId, sale.addressId, today, { lock: true, inScope, blocked: customer.isBlocked });
      const id = uuidv7();
      const row = { id, ...snapshot(plan, address, customerId), method: sale.method, reference: sale.reference, soldBy: actor.userId, createdAt: now };
      await tx.insert(customerPlans).values({ ...row, ...paidTerms(row, now) });
      await writeAudit(tx, actor, {
        action: "plan.sell",
        targetTable: "customer_plans",
        targetId: id,
        payload: { customerId, plan: plan.nameEn, pricePaise: plan.pricePaise, method: sale.method },
      });
      return { id };
    }),
  );
}
