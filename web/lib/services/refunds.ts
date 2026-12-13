import "server-only";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings, payments, refunds, type Booking, type Payment, type Refund } from "@/lib/db/schema";
import type { ActorType, PaymentStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, isStaff } from "@/lib/auth/permissions";
import { getPaymentsProvider, type PaymentsProvider } from "@/lib/payments/provider";
import { writeAudit } from "./audit";
import { notifyBookingEvent } from "./notify";

/*
 * Refunds of online payments and the late-cancel fee waiver (P7-T08; 05 §6.4, 06 §7).
 *
 *   startRefund           staff (`payment.refund`, the booking's city). Transaction 1 reserves the
 *                         amount (a `requested` row, audit); the Razorpay call runs with no lock;
 *                         transaction 2 saves Razorpay's answer: `pending` (the webhook finishes
 *                         it), applied at once when already `processed`, or `failed`.
 *   applyRefund           the money went back: payment + booking status, event `refunded` (the
 *                         customer is told). Shared with the webhook (payment-webhooks.ts).
 *   waiveCancellationFee  staff drop a cancelled booking's unpaid late-cancel fee.
 *
 * Refunds never touch the invoice or the partner ledger (03 §mechanic_ledger).
 */

type Deps = { provider?: PaymentsProvider | null; now?: Date };

export type StartedRefund = { id: string; amountPaise: number; status: "pending" | "processed" };

/** Razorpay refunds ₹1 or more (05 §6.1 amounts). */
export const MIN_REFUND_PAISE = 100;
const reasonText = z.string().trim().min(5).max(500);
const refundInput = z.object({
  paymentId: z.string().uuid(),
  amountPaise: z.number().int().min(MIN_REFUND_PAISE).max(50_000_000),
  reason: reasonText,
});
const waiveInput = z.object({ bookingId: z.string().uuid(), reason: reasonText });

/** Booking first, then the payment (the order every payment path locks in, so none deadlock). */
async function lockPayment(tx: Tx, paymentId: string): Promise<{ booking: Booking; payment: Payment } | null> {
  const [found] = await tx.select({ bookingId: payments.bookingId }).from(payments).where(eq(payments.id, paymentId)).limit(1);
  if (!found) return null;
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, found.bookingId)).for("update");
  const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for("update");
  return booking && payment ? { booking, payment } : null;
}

/**
 * Amount − processed refunds − refunds still in flight (`requested` / `pending`). A locking read:
 * it sees a refund another transaction committed after this one's snapshot (REPEATABLE READ).
 */
export async function refundableOf(tx: Tx, payment: Payment): Promise<number> {
  const open = await tx
    .select({ amount: refunds.amountPaise })
    .from(refunds)
    .where(and(eq(refunds.paymentId, payment.id), inArray(refunds.status, ["requested", "pending"])))
    .for("update");
  return Math.max(0, payment.amountPaise - payment.refundedPaise - open.reduce((sum, r) => sum + r.amount, 0));
}

/** What the booking's money adds up to after a refund (another payment may still cover it). */
async function statusAfterRefund(tx: Tx, booking: Booking): Promise<{ status: PaymentStatus; keptPaise: number }> {
  // Locking read: the latest rows, not this transaction's older snapshot.
  const rows = await tx
    .select({ amount: payments.amountPaise, refunded: payments.refundedPaise })
    .from(payments)
    .where(and(eq(payments.bookingId, booking.id), inArray(payments.status, ["captured", "refunded"])))
    .for("update");
  const keptPaise = rows.reduce((sum, r) => sum + r.amount - r.refunded, 0);
  if (booking.paymentStatus === "unpaid") return { status: "unpaid", keptPaise };
  if (keptPaise >= booking.totalDuePaise) return { status: "paid", keptPaise };
  return { status: keptPaise === 0 ? "refunded" : "partially_refunded", keptPaise };
}

/**
 * The money of `refund` went back (booking and payment locked by the caller): the payment's
 * refunded total (capped at its amount; full → `refunded`), the refund row `processed`, the
 * booking's status from the money it still holds, `double_payment` cleared once it holds no more
 * than is due, and the `refunded` event that tells the customer. Answers the amount applied.
 */
export async function applyRefund(
  tx: Tx,
  { booking, payment, refund, by, now }: { booking: Booking; payment: Payment; refund: Refund; by: { type: ActorType; id: string | null }; now: Date },
): Promise<number> {
  const refundedPaise = Math.min(payment.amountPaise, payment.refundedPaise + refund.amountPaise);
  const applied = refundedPaise - payment.refundedPaise;
  await tx
    .update(payments)
    .set({ refundedPaise, ...(refundedPaise >= payment.amountPaise ? { status: "refunded" as const } : {}) })
    .where(eq(payments.id, payment.id));
  await tx.update(refunds).set({ status: "processed", processedAt: now, error: null }).where(eq(refunds.id, refund.id));
  const { status, keptPaise } = await statusAfterRefund(tx, booking);
  const flags = keptPaise <= booking.totalDuePaise ? booking.flags.filter((f) => f !== "double_payment") : booking.flags;
  if (status !== booking.paymentStatus || flags.length !== booking.flags.length) {
    await tx.update(bookings).set({ paymentStatus: status, flags }).where(eq(bookings.id, booking.id));
  }
  const payload = { paymentId: payment.id, refundId: refund.razorpayRefundId, amountPaise: applied };
  await tx.insert(bookingEvents).values({ bookingId: booking.id, actorType: by.type, actorId: by.id, event: "refunded", payload });
  if (applied > 0) await notifyBookingEvent(tx, { bookingId: booking.id, event: "refunded", actor: by.type, payload });
  return applied;
}

/** Razorpay errors after which the refund may still have gone through: check the dashboard first. */
const UNSURE = new Set(["timeout", "network"]);

export async function startRefund(actor: Actor, input: unknown, deps: Deps = {}): Promise<StartedRefund> {
  if (!isStaff(actor) || !hasPermission(actor, "payment.refund")) throw new AppError("FORBIDDEN");
  const provider = "provider" in deps ? deps.provider : getPaymentsProvider();
  if (!provider) throw new AppError("PAYMENTS_OFF");
  const parsed = refundInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const { paymentId, amountPaise, reason } = parsed.data;
  const now = deps.now ?? new Date();
  const db = requireDb();

  // 1 · Reserve the amount: a second refund at the same moment sees this one.
  const reserved = await withTxRetry(() =>
    db.transaction(async (tx) => {
      const locked = await lockPayment(tx, paymentId);
      if (!locked || !hasPermission(actor, "payment.refund", locked.booking.city)) throw new AppError("NOT_FOUND");
      const { booking, payment } = locked;
      if (payment.method !== "razorpay" || payment.status !== "captured" || !payment.razorpayPaymentId) throw new AppError("NOT_ALLOWED");
      const refundable = await refundableOf(tx, payment);
      if (amountPaise > refundable) throw new AppError("REFUND_TOO_MUCH", `refundable ${refundable}`);
      const id = uuidv7();
      await tx.insert(refunds).values({ id, paymentId, bookingId: booking.id, amountPaise, status: "requested", reason, createdBy: actor.userId, createdAt: now });
      await writeAudit(tx, actor, { action: "payment.refund", targetTable: "payments", targetId: paymentId, payload: { bookingId: booking.id, refundId: id, amountPaise, reason } });
      return { id, razorpayPaymentId: payment.razorpayPaymentId, code: booking.code };
    }),
  );

  // 2 · Razorpay, outside any lock.
  const result = await provider.refund({ paymentId: reserved.razorpayPaymentId, amountPaise, notes: { gc_refund: reserved.id, booking_code: reserved.code } });

  // 3 · Save the answer. The webhook may have arrived first (it finds the row by the note).
  const outcome = await withTxRetry(() =>
    db.transaction(async (tx) => {
      const locked = await lockPayment(tx, paymentId);
      const [row] = await tx.select().from(refunds).where(eq(refunds.id, reserved.id)).for("update");
      const { booking, payment } = locked!;
      const by = { type: "admin" as const, id: actor.userId };
      if (row!.status === "processed") return { status: "processed" as const };
      if (!result.ok || result.value.status === "failed") {
        const error = result.ok ? "failed" : result.error;
        await tx.update(refunds).set({ status: "failed", error }).where(eq(refunds.id, row!.id));
        await tx.insert(bookingEvents).values({ bookingId: booking.id, actorType: "admin", actorId: actor.userId, event: "refund_failed", payload: { refundRowId: row!.id, amountPaise, error } });
        return { status: "failed" as const, error };
      }
      const razorpayRefundId = result.value.refundId;
      await tx.update(refunds).set({ razorpayRefundId, status: "pending" }).where(eq(refunds.id, row!.id));
      await tx.insert(bookingEvents).values({ bookingId: booking.id, actorType: "admin", actorId: actor.userId, event: "refund_started", payload: { refundId: razorpayRefundId, amountPaise, reason } });
      if (result.value.status === "processed") {
        await applyRefund(tx, { booking, payment, refund: { ...row!, razorpayRefundId, status: "pending" }, by, now });
        return { status: "processed" as const };
      }
      return { status: "pending" as const };
    }),
  );
  if (outcome.status === "failed") {
    console.warn("[refunds] not made", reserved.code, outcome.error);
    // Timed out / no network: the refund may have gone through — staff check the dashboard first.
    throw UNSURE.has(outcome.error) ? new AppError("REFUND_UNSURE", outcome.error) : new AppError("PAYMENT_PROVIDER_ERROR", outcome.error);
  }
  return { id: reserved.id, amountPaise, status: outcome.status };
}

export async function waiveCancellationFee(actor: Actor, input: unknown): Promise<void> {
  if (!isStaff(actor) || !hasPermission(actor, "payment.refund")) throw new AppError("FORBIDDEN");
  const parsed = waiveInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const { bookingId, reason } = parsed.data;
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking || !hasPermission(actor, "payment.refund", booking.city)) throw new AppError("NOT_FOUND");
      if (booking.status !== "cancelled" || booking.paymentStatus !== "unpaid" || booking.cancellationFeePaise === 0 || booking.feeCarriedTo) {
        throw new AppError("NOT_ALLOWED");
      }
      const amountPaise = booking.cancellationFeePaise;
      await tx.update(bookings).set({ cancellationFeePaise: 0, totalDuePaise: 0 }).where(eq(bookings.id, booking.id));
      await tx.insert(bookingEvents).values({ bookingId, actorType: "admin", actorId: actor.userId, event: "fee_waived", payload: { amountPaise, reason } });
      await writeAudit(tx, actor, { action: "booking.fee_waive", targetTable: "bookings", targetId: bookingId, payload: { amountPaise, reason } });
    }),
  );
}
