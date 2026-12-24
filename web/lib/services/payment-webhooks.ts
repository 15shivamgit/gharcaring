import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings, payments, refunds, webhookEvents, type Booking, type Payment, type Refund } from "@/lib/db/schema";
import type { WebhookOutcome } from "@/lib/db/schema/enums";
import { getPaymentsProvider, type PaymentsProvider } from "@/lib/payments/provider";
import { flagBooking, settleCaptured, type Settler } from "./online-payments";
import { applyRefund } from "./refunds";
import { activatePlanFromWebhook, isPlanOrder } from "./plan-purchases";

/*
 * Razorpay webhooks (P7-T03, 05 §6.3): `payment.captured`, `payment.failed`, `refund.processed`,
 * `refund.failed` (P7-T08, 05 §6.4: matched to our `refunds` row by id or its `gc_refund` note).
 * An order that is an AMC plan purchase's (P9-T08, 06 §18.2) activates the plan instead.
 * Signature first (raw body, webhook secret), then ONE transaction per event that also writes its
 * `webhook_events` row — unique per event id, so a repeat changes nothing and a crash rolls both
 * back for Razorpay's retry. Unknown events, orders and payments are answered 200 ("ignored") so
 * Razorpay stops retrying; only our own failures answer 5xx.
 */

export const MAX_WEBHOOK_BYTES = 64 * 1024;
const SYSTEM: Settler = { type: "system", id: null };

export type WebhookAnswer = { status: number; body: Record<string, unknown> };
type Handled = { outcome: WebhookOutcome; note: string | null; bookingId: string | null; entityId: string | null };
type Deps = { provider?: PaymentsProvider | null; now?: Date };

const paymentEntity = z.object({
  id: z.string().regex(/^pay_[A-Za-z0-9]{8,32}$/),
  order_id: z.string().max(40).nullish(),
  amount: z.number().int().nonnegative(),
  currency: z.string().max(8),
  status: z.string().max(20).nullish(),
  method: z.string().max(20).nullish(),
  error_code: z.string().max(60).nullish(),
  error_reason: z.string().max(60).nullish(),
});
const refundEntity = z.object({
  id: z.string().regex(/^rfnd_[A-Za-z0-9]{8,32}$/),
  payment_id: z.string().regex(/^pay_[A-Za-z0-9]{8,32}$/),
  amount: z.number().int().positive(),
  // An object, or [] when empty.
  notes: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]).nullish(),
  error_code: z.string().max(60).nullish(),
});
type RefundEntity = z.output<typeof refundEntity>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const envelope = z.object({
  event: z.string().min(1).max(40),
  payload: z
    .object({
      payment: z.object({ entity: z.unknown() }).optional(),
      refund: z.object({ entity: z.unknown() }).optional(),
    })
    .passthrough()
    .optional(),
});

type PaymentEntity = z.output<typeof paymentEntity>;

/** What we keep from Razorpay's payment: never the email, phone, VPA or card details. */
function safeRaw(event: string, p: PaymentEntity): Record<string, unknown> {
  return {
    event,
    id: p.id,
    status: p.status ?? null,
    method: p.method ?? null,
    amount: p.amount,
    currency: p.currency,
    order_id: p.order_id ?? null,
    error_code: p.error_code ?? null,
    error_reason: p.error_reason ?? null,
  };
}

const note = (value: string | null | undefined) => (value ? value.replace(/[^\x20-\x7e]/g, "").slice(0, 100) || null : null);
const ignored = (reason: string, bookingId: string | null = null, entityId: string | null = null): Handled => ({ outcome: "ignored", note: reason, bookingId, entityId });

/** The booking (locked first, like the Checkout confirm, so the two never deadlock), then its row again, locked. */
async function lockPair(tx: Tx, rowId: string, bookingId: string): Promise<{ booking: Booking; row: Payment }> {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
  const [row] = await tx.select().from(payments).where(eq(payments.id, rowId)).for("update");
  return { booking: booking!, row: row! };
}

async function orderRow(tx: Tx, orderId: string | null | undefined): Promise<Payment | undefined> {
  if (!orderId) return undefined;
  const [row] = await tx
    .select()
    .from(payments)
    .where(and(eq(payments.razorpayOrderId, orderId), eq(payments.method, "razorpay")))
    .orderBy(payments.id)
    .limit(1);
  return row;
}

async function onCaptured(tx: Tx, event: string, p: PaymentEntity, now: Date): Promise<Handled> {
  const found = await orderRow(tx, p.order_id);
  if (!found) {
    const plan = await activatePlanFromWebhook(tx, { id: p.id, orderId: p.order_id, amount: p.amount, currency: p.currency }, now);
    return plan.found ? { outcome: plan.outcome, note: plan.note, bookingId: null, entityId: p.id } : ignored("unknown_order", null, p.id);
  }
  const { booking, row } = await lockPair(tx, found.id, found.bookingId);
  if (p.amount !== row.amountPaise || p.currency !== "INR") return ignored("amount_mismatch", booking.id, p.id);
  const raw = safeRaw(event, p);

  if (row.status === "created" || row.status === "failed") {
    const [used] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.razorpayPaymentId, p.id)).limit(1);
    if (used) return ignored("payment_id_used", booking.id, p.id);
    const { paid } = await settleCaptured(tx, booking, row, SYSTEM, p.id, now, raw);
    return { outcome: "applied", note: paid ? "paid" : "flagged", bookingId: booking.id, entityId: p.id };
  }
  if (row.razorpayPaymentId === p.id) {
    // Checkout's confirm got there first: keep Razorpay's facts, nothing else changes.
    await tx.update(payments).set({ raw }).where(eq(payments.id, row.id));
    return ignored("already_captured", booking.id, p.id);
  }
  // A second successful payment on the same order: keep the money on record and flag it for a refund.
  const [used] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.razorpayPaymentId, p.id)).limit(1);
  if (used) return ignored("payment_id_used", booking.id, p.id);
  const id = uuidv7();
  await tx.insert(payments).values({
    id,
    bookingId: booking.id,
    amountPaise: p.amount,
    method: "razorpay",
    status: "captured",
    paidTo: "company",
    razorpayOrderId: row.razorpayOrderId,
    razorpayPaymentId: p.id,
    raw,
    capturedAt: now,
    createdAt: now,
  });
  await flagBooking(tx, booking, SYSTEM, "double_payment", { paymentId: id, amountPaise: p.amount });
  return { outcome: "applied", note: "other_payment", bookingId: booking.id, entityId: p.id };
}

async function onFailed(tx: Tx, event: string, p: PaymentEntity): Promise<Handled> {
  const found = await orderRow(tx, p.order_id);
  if (!found) {
    // A failed try on a plan order: the customer can try again; nothing to record.
    if (await isPlanOrder(tx, p.order_id)) return ignored("plan_payment_failed", null, p.id);
    return ignored("unknown_order", null, p.id);
  }
  const { booking, row } = await lockPair(tx, found.id, found.bookingId);
  if (row.status !== "created" && row.status !== "failed") return ignored("already_captured", booking.id, p.id);
  if (row.status === "created") await tx.update(payments).set({ status: "failed", raw: safeRaw(event, p) }).where(eq(payments.id, row.id));
  await tx.insert(bookingEvents).values({
    bookingId: booking.id,
    actorType: "system",
    event: "payment_failed",
    payload: { paymentId: row.id, razorpayPaymentId: p.id, code: p.error_code ?? null, reason: p.error_reason ?? null },
  });
  console.warn("[webhooks] payment failed", booking.code, p.error_code ?? "-", p.error_reason ?? "-");
  return { outcome: "applied", note: note(p.error_code) ?? "failed", bookingId: booking.id, entityId: p.id };
}

/**
 * Our refund row for Razorpay's refund, locked: by its `rfnd_…` id, else by our `gc_refund` note
 * (the API answer was lost). Locking reads see what `startRefund` committed a moment ago.
 */
async function refundRow(tx: Tx, refund: RefundEntity): Promise<Refund | undefined> {
  const [byId] = await tx.select().from(refunds).where(eq(refunds.razorpayRefundId, refund.id)).limit(1).for("update");
  if (byId) return byId;
  const ref = refund.notes && !Array.isArray(refund.notes) ? refund.notes.gc_refund : undefined;
  if (typeof ref !== "string" || !UUID.test(ref)) return undefined;
  const [byNote] = await tx.select().from(refunds).where(and(eq(refunds.id, ref), isNull(refunds.razorpayRefundId))).limit(1).for("update");
  return byNote;
}

async function onRefund(tx: Tx, refund: RefundEntity, now: Date): Promise<Handled> {
  const [found] = await tx.select().from(payments).where(eq(payments.razorpayPaymentId, refund.payment_id)).limit(1);
  if (!found) return ignored("unknown_payment", null, refund.id);
  const { booking, row } = await lockPair(tx, found.id, found.bookingId);
  let mine = await refundRow(tx, refund);
  if (mine) {
    if (mine.status === "processed") return ignored("already_refunded", booking.id, refund.id);
    if (mine.paymentId !== row.id) return ignored("refund_mismatch", booking.id, refund.id);
    // Razorpay's amount is what went back (normally the same as asked).
    await tx.update(refunds).set({ razorpayRefundId: refund.id, amountPaise: refund.amount }).where(eq(refunds.id, mine.id));
    mine = { ...mine, razorpayRefundId: refund.id, amountPaise: refund.amount };
  } else {
    // Made in Razorpay's dashboard: record it, then apply it like ours.
    const id = uuidv7();
    await tx.insert(refunds).values({ id, paymentId: row.id, bookingId: booking.id, amountPaise: refund.amount, status: "pending", razorpayRefundId: refund.id, createdAt: now });
    [mine] = await tx.select().from(refunds).where(eq(refunds.id, id));
  }
  const applied = await applyRefund(tx, { booking, payment: row, refund: mine!, by: SYSTEM, now });
  return { outcome: "applied", note: row.refundedPaise + applied >= row.amountPaise ? "full" : "partial", bookingId: booking.id, entityId: refund.id };
}

async function onRefundFailed(tx: Tx, refund: RefundEntity): Promise<Handled> {
  const [found] = await tx.select().from(payments).where(eq(payments.razorpayPaymentId, refund.payment_id)).limit(1);
  if (!found) return ignored("unknown_payment", null, refund.id);
  const { booking } = await lockPair(tx, found.id, found.bookingId);
  const mine = await refundRow(tx, refund);
  if (!mine) return ignored("unknown_refund", booking.id, refund.id);
  if (mine.status === "processed" || mine.status === "failed") return ignored(`already_${mine.status}`, booking.id, refund.id);
  const error = note(refund.error_code) ?? "failed";
  await tx.update(refunds).set({ status: "failed", razorpayRefundId: refund.id, error: error.slice(0, 60) }).where(eq(refunds.id, mine.id));
  await tx.insert(bookingEvents).values({
    bookingId: booking.id,
    actorType: "system",
    event: "refund_failed",
    payload: { refundId: refund.id, amountPaise: mine.amountPaise, error },
  });
  console.warn("[webhooks] refund failed", booking.code, error);
  return { outcome: "applied", note: "refund_failed", bookingId: booking.id, entityId: refund.id };
}

async function handle(tx: Tx, event: string, payload: z.output<typeof envelope>["payload"], now: Date): Promise<Handled> {
  switch (event) {
    case "payment.captured":
    case "payment.failed": {
      const p = paymentEntity.safeParse(payload?.payment?.entity);
      if (!p.success) return ignored("bad_entity");
      return event === "payment.captured" ? onCaptured(tx, event, p.data, now) : onFailed(tx, event, p.data);
    }
    case "refund.processed":
    case "refund.failed": {
      const r = refundEntity.safeParse(payload?.refund?.entity);
      if (!r.success) return ignored("bad_entity");
      return event === "refund.processed" ? onRefund(tx, r.data, now) : onRefundFailed(tx, r.data);
    }
    default:
      return ignored("unhandled_event");
  }
}

/** MySQL's duplicate key on the event-id index (not on any other unique key). */
function isDuplicateEvent(error: unknown): boolean {
  let e: unknown = error;
  for (let i = 0; i < 3 && e && typeof e === "object"; i++) {
    const { errno, message } = e as { errno?: unknown; message?: unknown };
    if (errno === 1062 && typeof message === "string" && message.includes("webhook_events_provider_event_uq")) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

const EVENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The route's work (app/api/webhooks/razorpay): answers the status and a small JSON body. */
export async function handleRazorpayWebhook(
  rawBody: string,
  headers: { signature: string | null; eventId: string | null },
  deps: Deps = {},
): Promise<WebhookAnswer> {
  const provider = "provider" in deps ? deps.provider : getPaymentsProvider();
  if (!provider?.webhooksOn) return { status: 503, body: { error: "WEBHOOKS_OFF" } };
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) return { status: 413, body: { error: "TOO_LARGE" } };
  if (!provider.verifyWebhook(rawBody, headers.signature)) {
    console.warn("[webhooks] bad signature");
    return { status: 400, body: { error: "BAD_SIGNATURE" } };
  }
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    json = null;
  }
  const parsed = envelope.safeParse(json);
  if (!parsed.success) {
    console.warn("[webhooks] bad body");
    return { status: 400, body: { error: "BAD_BODY" } };
  }
  const { event, payload } = parsed.data;
  const eventId = headers.eventId && EVENT_ID.test(headers.eventId) ? headers.eventId : createHash("sha256").update(rawBody).digest("hex");
  const now = deps.now ?? new Date();

  try {
    const result = await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [seen] = await tx
          .select({ id: webhookEvents.id })
          .from(webhookEvents)
          .where(and(eq(webhookEvents.provider, "razorpay"), eq(webhookEvents.eventId, eventId)))
          .limit(1);
        if (seen) return null;
        const handled = await handle(tx, event, payload, now);
        await tx.insert(webhookEvents).values({ id: uuidv7(), provider: "razorpay", eventId, event, ...handled, receivedAt: now });
        return handled;
      }),
    );
    if (!result) return { status: 200, body: { ok: true, duplicate: true } };
    if (result.outcome === "ignored") console.warn("[webhooks] ignored", event, eventId, result.note);
    return { status: 200, body: { ok: true, outcome: result.outcome, note: result.note } };
  } catch (error) {
    // The same event delivered twice at once: the other delivery did the work.
    if (isDuplicateEvent(error)) return { status: 200, body: { ok: true, duplicate: true } };
    throw error;
  }
}
