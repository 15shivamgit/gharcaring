import "server-only";
import { and, asc, desc, eq, gte, inArray, like, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, invoices, payments, profiles, refunds } from "@/lib/db/schema";
import type { PaymentMethod, PaymentPayee, PaymentTxnStatus } from "@/lib/db/schema/enums";
import type { InvoiceDetails } from "@/lib/invoices/details";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission, seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import {
  FOLLOW_UP_AFTER_MINUTES,
  FOLLOW_UP_DAYS,
  PAYMENTS_PAGE_ROWS,
  monthRange,
  rangeOf,
  type PaymentFilters,
  type PaymentSearch,
} from "@/lib/payments/admin-filters";

/*
 * Finance views (AC-T15, 09 §6.5): `payment.view`, bookings in the staff's cities only.
 *
 *   listPaymentsForAdmin   the Payments tab: rows, totals and whether there are more
 *   paymentRowsForExport   the same rows for the CSV, up to a cap
 *   listPaymentFollowUps   unpaid bookings whose online payment failed or was dropped
 *   listInvoicesForAdmin   invoices of a month, or found by number / booking code
 *   invoicesForGstExport   one month's invoices with their frozen lines, by number
 */

function requireView(actor: Actor) {
  if (!hasPermission(actor, "payment.view")) throw new AppError("FORBIDDEN");
}

function inScope(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? inArray(bookings.city, scope) : undefined;
}

const NOTHING = sql`1 = 0`;

function searchWhere(search: PaymentSearch): SQL {
  const db = requireDb();
  switch (search.kind) {
    case "payment_id":
      return eq(payments.razorpayPaymentId, search.value);
    case "order_id":
      return eq(payments.razorpayOrderId, search.value);
    case "refund_id":
      return inArray(payments.id, db.select({ id: refunds.paymentId }).from(refunds).where(eq(refunds.razorpayRefundId, search.value)));
    case "invoice":
      return inArray(payments.bookingId, db.select({ id: invoices.bookingId }).from(invoices).where(eq(invoices.number, search.value)));
    case "code":
      return eq(bookings.code, search.value);
    case "code_part":
      return like(bookings.code, `%${search.value.replace(/[\\%_]/g, "\\$&")}%`);
  }
}

function paymentsWhere(actor: Actor, f: PaymentFilters): SQL | undefined {
  const conditions: (SQL | undefined)[] = [inScope(actor)];
  if (f.q) {
    // A search finds the payment whatever its date; text that can't be an id or a code finds nothing.
    conditions.push(f.search ? searchWhere(f.search) : NOTHING);
  } else {
    const { start, end } = rangeOf(f.from, f.to);
    conditions.push(gte(payments.createdAt, start), lt(payments.createdAt, end));
  }
  if (f.method) conditions.push(eq(payments.method, f.method));
  if (f.status) conditions.push(eq(payments.status, f.status));
  return and(...conditions);
}

export type AdminPaymentRow = {
  id: string;
  bookingId: string;
  bookingCode: string;
  city: string | null;
  method: PaymentMethod;
  paidTo: PaymentPayee;
  status: PaymentTxnStatus;
  amountPaise: number;
  refundedPaise: number;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  invoiceNumber: string | null;
  createdAt: Date;
  capturedAt: Date | null;
  /** A received online payment not fully refunded, and the staff may refund in its city. */
  canRefund: boolean;
};

async function paymentRows(actor: Actor, f: PaymentFilters, limit: number): Promise<AdminPaymentRow[]> {
  const rows = await requireDb()
    .select({
      id: payments.id,
      bookingId: payments.bookingId,
      bookingCode: bookings.code,
      city: bookings.city,
      method: payments.method,
      paidTo: payments.paidTo,
      status: payments.status,
      amountPaise: payments.amountPaise,
      refundedPaise: payments.refundedPaise,
      razorpayOrderId: payments.razorpayOrderId,
      razorpayPaymentId: payments.razorpayPaymentId,
      invoiceNumber: invoices.number,
      createdAt: payments.createdAt,
      capturedAt: payments.capturedAt,
    })
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .leftJoin(invoices, eq(invoices.paymentId, payments.id))
    .where(paymentsWhere(actor, f))
    .orderBy(desc(payments.createdAt), desc(payments.id))
    .limit(limit);
  return rows.map((r) => ({
    ...r,
    canRefund:
      r.method === "razorpay" && r.status === "captured" && r.refundedPaise < r.amountPaise && hasPermission(actor, "payment.refund", r.city),
  }));
}

export type PaymentTotals = { count: number; receivedPaise: number; refundedPaise: number };

export async function listPaymentsForAdmin(actor: Actor, f: PaymentFilters): Promise<{ rows: AdminPaymentRow[]; more: boolean; totals: PaymentTotals }> {
  requireView(actor);
  const [rows, [totals]] = await Promise.all([
    paymentRows(actor, f, PAYMENTS_PAGE_ROWS + 1),
    requireDb()
      .select({
        count: sql<number>`count(*)`,
        received: sql<string | null>`sum(case when ${payments.status} in ('captured', 'refunded') then ${payments.amountPaise} else 0 end)`,
        refunded: sql<string | null>`sum(${payments.refundedPaise})`,
      })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .where(paymentsWhere(actor, f)),
  ]);
  return {
    rows: rows.slice(0, PAYMENTS_PAGE_ROWS),
    more: rows.length > PAYMENTS_PAGE_ROWS,
    totals: { count: Number(totals?.count ?? 0), receivedPaise: Number(totals?.received ?? 0), refundedPaise: Number(totals?.refunded ?? 0) },
  };
}

/** The Payments tab's rows for the CSV, newest first; `limit` is the cap + 1 so the caller can tell. */
export async function paymentRowsForExport(actor: Actor, f: PaymentFilters, limit: number): Promise<AdminPaymentRow[]> {
  requireView(actor);
  return paymentRows(actor, f, limit);
}

export type FollowUpRow = {
  bookingId: string;
  bookingCode: string;
  city: string | null;
  customerName: string | null;
  /** Masked unless the role sees full phones. */
  phone: string | null;
  /** Whether `phone` is the whole number (a call link). */
  fullPhone: boolean;
  amountPaise: number;
  attempts: number;
  lastStatus: PaymentTxnStatus;
  lastAt: Date;
};

/**
 * Unpaid bookings (not cancelled without a fee) whose online payment failed, or was started over
 * 30 minutes ago and never received, in the last 30 days; newest attempt first, one row per booking.
 */
export async function listPaymentFollowUps(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<FollowUpRow[]> {
  requireView(actor);
  const stale = new Date(now.getTime() - FOLLOW_UP_AFTER_MINUTES * 60_000);
  const since = new Date(now.getTime() - FOLLOW_UP_DAYS * 86_400_000);
  const rows = await requireDb()
    .select({
      bookingId: bookings.id,
      bookingCode: bookings.code,
      city: bookings.city,
      customerName: profiles.fullName,
      phone: profiles.phone,
      amountPaise: payments.amountPaise,
      status: payments.status,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .leftJoin(profiles, eq(profiles.id, bookings.customerId))
    .where(
      and(
        inScope(actor),
        eq(payments.method, "razorpay"),
        or(eq(payments.status, "failed"), and(eq(payments.status, "created"), lt(payments.createdAt, stale))),
        gte(payments.createdAt, since),
        eq(bookings.paymentStatus, "unpaid"),
        or(ne(bookings.status, "cancelled"), sql`${bookings.cancellationFeePaise} > 0`),
      ),
    )
    .orderBy(desc(payments.createdAt))
    .limit(1_000);
  const full = seesFullPhones(actor);
  const byBooking = new Map<string, FollowUpRow>();
  for (const r of rows) {
    const seen = byBooking.get(r.bookingId);
    if (seen) {
      seen.attempts += 1;
      continue;
    }
    byBooking.set(r.bookingId, {
      bookingId: r.bookingId,
      bookingCode: r.bookingCode,
      city: r.city,
      customerName: r.customerName,
      phone: r.phone ? (full ? r.phone : maskPhone(r.phone)) : null,
      fullPhone: full && r.phone !== null,
      amountPaise: r.amountPaise,
      attempts: 1,
      lastStatus: r.status,
      lastAt: r.createdAt,
    });
  }
  return [...byBooking.values()];
}

export type AdminInvoiceRow = {
  id: string;
  number: string;
  bookingId: string;
  bookingCode: string;
  amountPaise: number;
  issuedAt: Date;
};

/** A month's invoices (newest first), or — with a search — the invoice by number or booking code, any month. */
export async function listInvoicesForAdmin(
  actor: Actor,
  { month, q }: { month: string; q?: string },
): Promise<{ rows: AdminInvoiceRow[]; more: boolean }> {
  requireView(actor);
  const text = (q ?? "").trim().toUpperCase();
  let match: SQL;
  if (text) {
    match = /^[A-Z0-9/-]+$/.test(text) ? or(eq(invoices.number, text), eq(bookings.code, text))! : NOTHING;
  } else {
    const { start, end } = monthRange(month);
    match = and(gte(invoices.issuedAt, start), lt(invoices.issuedAt, end))!;
  }
  const rows = await requireDb()
    .select({
      id: invoices.id,
      number: invoices.number,
      bookingId: invoices.bookingId,
      bookingCode: bookings.code,
      amountPaise: invoices.amountPaise,
      issuedAt: invoices.issuedAt,
    })
    .from(invoices)
    .innerJoin(bookings, eq(bookings.id, invoices.bookingId))
    .where(and(inScope(actor), match))
    .orderBy(desc(invoices.issuedAt), desc(invoices.seq))
    .limit(PAYMENTS_PAGE_ROWS + 1);
  return { rows: rows.slice(0, PAYMENTS_PAGE_ROWS), more: rows.length > PAYMENTS_PAGE_ROWS };
}

export type GstInvoiceRow = {
  number: string;
  issuedAt: Date;
  bookingCode: string;
  amountPaise: number;
  details: InvoiceDetails;
  refundedPaise: number;
};

/** One month's invoices with their frozen details, in number order; `limit` is the cap + 1. */
export async function invoicesForGstExport(actor: Actor, month: string, limit: number): Promise<GstInvoiceRow[]> {
  requireView(actor);
  const { start, end } = monthRange(month);
  return requireDb()
    .select({
      number: invoices.number,
      issuedAt: invoices.issuedAt,
      bookingCode: bookings.code,
      amountPaise: invoices.amountPaise,
      details: invoices.details,
      refundedPaise: payments.refundedPaise,
    })
    .from(invoices)
    .innerJoin(bookings, eq(bookings.id, invoices.bookingId))
    .innerJoin(payments, eq(payments.id, invoices.paymentId))
    .where(and(inScope(actor), gte(invoices.issuedAt, start), lt(invoices.issuedAt, end)))
    .orderBy(asc(invoices.financialYear), asc(invoices.seq))
    .limit(limit);
}

/** The dashboard's Finance card: bookings to follow up and refunds still on their way, in the staff's cities. */
export async function financeCounts(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<{ followUps: number; refundsPending: number }> {
  requireView(actor);
  const [followUps, [pending]] = await Promise.all([
    listPaymentFollowUps(actor, { now }),
    requireDb()
      .select({ n: sql<number>`count(*)` })
      .from(refunds)
      .innerJoin(bookings, eq(bookings.id, refunds.bookingId))
      .where(and(inScope(actor), inArray(refunds.status, ["requested", "pending"]))),
  ]);
  return { followUps: followUps.length, refundsPending: Number(pending?.n ?? 0) };
}
