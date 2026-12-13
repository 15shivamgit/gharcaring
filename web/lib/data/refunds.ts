import "server-only";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, payments, profiles, refunds } from "@/lib/db/schema";
import type { PaymentMethod, PaymentPayee, PaymentTxnStatus, RefundStatus } from "@/lib/db/schema/enums";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/*
 * Reads for refunds and late-cancel fees (P7-T08; 05 §6.4, 06 §7, 03 §3a). Staff see payments and
 * refunds with `payment.view` in the booking's city (the caller has checked the booking itself);
 * the customer sees only amounts and states on their receipt, never the reason or who.
 */

/** The customer's view: money given back and money on its way back. */
export type RefundSummary = { refundedPaise: number; pendingPaise: number };

export async function refundSummaryOf(bookingId: string): Promise<RefundSummary> {
  const rows = await requireDb()
    .select({ status: refunds.status, amount: sql<string>`sum(${refunds.amountPaise})` })
    .from(refunds)
    .where(and(eq(refunds.bookingId, bookingId), inArray(refunds.status, ["pending", "processed", "requested"])))
    .groupBy(refunds.status);
  const sum = (s: RefundStatus[]) => rows.filter((r) => s.includes(r.status)).reduce((n, r) => n + Number(r.amount), 0);
  return { refundedPaise: sum(["processed"]), pendingPaise: sum(["requested", "pending"]) };
}

export type AdminRefund = {
  id: string;
  amountPaise: number;
  status: RefundStatus;
  razorpayRefundId: string | null;
  reason: string | null;
  error: string | null;
  by: string | null;
  createdAt: Date;
  processedAt: Date | null;
};

export type AdminPayment = {
  id: string;
  amountPaise: number;
  method: PaymentMethod;
  status: PaymentTxnStatus;
  paidTo: PaymentPayee;
  razorpayPaymentId: string | null;
  refundedPaise: number;
  capturedAt: Date | null;
  createdAt: Date;
  /** What staff can still refund in the app (online, captured, minus refunds in flight); 0 = no form. */
  refundablePaise: number;
  refunds: AdminRefund[];
};

/** The booking's payments with their refunds, newest first, for `payment.view` in the city (else null). */
export async function paymentsForAdmin(actor: Actor, booking: { id: string; city: string | null }): Promise<AdminPayment[] | null> {
  if (!hasPermission(actor, "payment.view", booking.city)) return null;
  const db = requireDb();
  const [rows, refundRows] = await Promise.all([
    db
      .select({
        id: payments.id,
        amountPaise: payments.amountPaise,
        method: payments.method,
        status: payments.status,
        paidTo: payments.paidTo,
        razorpayPaymentId: payments.razorpayPaymentId,
        refundedPaise: payments.refundedPaise,
        capturedAt: payments.capturedAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(eq(payments.bookingId, booking.id))
      .orderBy(desc(payments.id)),
    db
      .select({
        id: refunds.id,
        paymentId: refunds.paymentId,
        amountPaise: refunds.amountPaise,
        status: refunds.status,
        razorpayRefundId: refunds.razorpayRefundId,
        reason: refunds.reason,
        error: refunds.error,
        by: profiles.fullName,
        createdAt: refunds.createdAt,
        processedAt: refunds.processedAt,
      })
      .from(refunds)
      .leftJoin(profiles, eq(profiles.id, refunds.createdBy))
      .where(eq(refunds.bookingId, booking.id))
      .orderBy(desc(refunds.id)),
  ]);
  return rows.map((p) => {
    const mine = refundRows.filter((r) => r.paymentId === p.id).map(({ paymentId: _, ...r }) => r);
    const inFlight = mine.filter((r) => r.status === "requested" || r.status === "pending").reduce((n, r) => n + r.amountPaise, 0);
    const online = p.method === "razorpay" && p.status === "captured" && p.razorpayPaymentId !== null;
    return { ...p, refundablePaise: online ? Math.max(0, p.amountPaise - p.refundedPaise - inFlight) : 0, refunds: mine };
  });
}

/** Late-cancel fees the customer owes that their next booking would carry (06 §7): total and count. */
export async function owedLateFeeOf(actor: Actor): Promise<{ totalPaise: number; count: number }> {
  if (actor.role !== "customer") return { totalPaise: 0, count: 0 };
  const [row] = await requireDb()
    .select({ total: sql<string | null>`sum(${bookings.cancellationFeePaise})`, count: sql<number>`count(*)` })
    .from(bookings)
    .where(
      and(
        eq(bookings.customerId, actor.userId),
        eq(bookings.status, "cancelled"),
        eq(bookings.paymentStatus, "unpaid"),
        isNull(bookings.feeCarriedTo),
        gt(bookings.cancellationFeePaise, 0),
      ),
    );
  return { totalPaise: Number(row?.total ?? 0), count: Number(row?.count ?? 0) };
}

/** The booking a cancelled booking's fee was carried to: its id and code (the customer's own). */
export async function carriedToOf(bookingId: string | null): Promise<{ id: string; code: string } | null> {
  if (!bookingId) return null;
  const [row] = await requireDb().select({ id: bookings.id, code: bookings.code }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  return row ?? null;
}
