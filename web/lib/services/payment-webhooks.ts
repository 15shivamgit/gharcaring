import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings, payments, webhookEvents, type Booking, type Payment } from "@/lib/db/schema";
import type { PaymentStatus, WebhookOutcome } from "@/lib/db/schema/enums";
import { getPaymentsProvider, type PaymentsProvider } from "@/lib/payments/provider";
import { flagBooking, settleCaptured, type Settler } from "./online-payments";

/*
 * Razorpay webhooks (P7-T03, 05 §6.3): `payment.captured`, `payment.failed`, `refund.processed`.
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
});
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
  if (!found) return ignored("unknown_order", null, p.id);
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
  if (!found) return ignored("unknown_order", null, p.id);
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

/** What the booking's money adds up to after a refund (another payment may still cover it). */
async function statusAfterRefund(tx: Tx, booking: Booking): Promise<PaymentStatus> {
  if (booking.paymentStatus === "unpaid") return "unpaid";
  const rows = await tx
    .select({ amount: payments.amountPaise, refunded: payments.refundedPaise })
    .from(payments)
    .where(and(eq(payments.bookingId, booking.id), inArray(payments.status, ["captured", "refunded"])));
  const kept = rows.reduce((sum, r) => sum + r.amount - r.refunded, 0);
  if (kept >= booking.totalDuePaise) return "paid";
  return kept === 0 ? "refunded" : "partially_refunded";
}

async function onRefund(tx: Tx, refund: z.output<typeof refundEntity>): Promise<Handled> {
  const [done] = await tx
    .select({ id: webhookEvents.id })
    .from(webhookEvents)
    .where(and(eq(webhookEvents.event, "refund.processed"), eq(webhookEvents.entityId, refund.id), eq(webhookEvents.outcome, "applied")))
    .limit(1);
  const [found] = await tx.select().from(payments).where(eq(payments.razorpayPaymentId, refund.payment_id)).limit(1);
  if (!found) return ignored("unknown_payment", null, refund.id);
  if (done) return ignored("already_refunded", found.bookingId, refund.id);
  const { booking, row } = await lockPair(tx, found.id, found.bookingId);
  const refundedPaise = Math.min(row.amountPaise, row.refundedPaise + refund.amount);
  const applied = refundedPaise - row.refundedPaise;
  await tx
    .update(payments)
    .set({ refundedPaise, ...(refundedPaise >= row.amountPaise ? { status: "refunded" as const } : {}) })
    .where(eq(payments.id, row.id));
  const paymentStatus = await statusAfterRefund(tx, booking);
  if (paymentStatus !== booking.paymentStatus) await tx.update(bookings).set({ paymentStatus }).where(eq(bookings.id, booking.id));
  await tx.insert(bookingEvents).values({
    bookingId: booking.id,
    actorType: "system",
    event: "refunded",
    payload: { paymentId: row.id, refundId: refund.id, amountPaise: applied },
  });
  return { outcome: "applied", note: refundedPaise >= row.amountPaise ? "full" : "partial", bookingId: booking.id, entityId: refund.id };
}

async function handle(tx: Tx, event: string, payload: z.output<typeof envelope>["payload"], now: Date): Promise<Handled> {
  switch (event) {
    case "payment.captured":
    case "payment.failed": {
      const p = paymentEntity.safeParse(payload?.payment?.entity);
      if (!p.success) return ignored("bad_entity");
      return event === "payment.captured" ? onCaptured(tx, event, p.data, now) : onFailed(tx, event, p.data);
    }
    case "refund.processed": {
      const r = refundEntity.safeParse(payload?.refund?.entity);
      return r.success ? onRefund(tx, r.data) : ignored("bad_entity");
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
