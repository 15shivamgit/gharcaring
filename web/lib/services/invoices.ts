import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db/client";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { appSettings, bookings, estimates, invoices, payments, serviceCategories, type Booking, type Invoice } from "@/lib/db/schema";
import type { PaymentMethod, PaymentPayee } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import { buildInvoiceDetails, financialYearOf, formatInvoiceNumber } from "@/lib/invoices/details";
import { planReceiptNo } from "@/lib/plans/purchase";
import { resolveSetting, type SettingKey } from "@/lib/settings/registry";

/*
 * Invoices (P7-T07, FR-C-20, 03-data-model §invoices).
 *
 *   issueInvoice   inside the transaction that makes a booking paid (completeJob, recordPayment,
 *                  settleCaptured — next to postJobLedger); the booking row is already locked.
 *   ensureInvoice  a booking paid before invoices existed: issued on its first download.
 *
 * Numbers come from invoice_counters (one row per financial year, LAST_INSERT_ID like
 * booking_code_counters): the row stays locked until the payment commits, so a year's numbers are
 * consecutive with no gaps. The details are frozen; refunds don't change them.
 */

export type PaidPayment = { id: string; amountPaise: number; method: PaymentMethod; paidTo: PaymentPayee; paidAt: Date };

const SELLER_KEYS = ["business_name", "business_address", "business_gstin", "support_phone", "warranty_days"] as const satisfies readonly SettingKey[];

async function settingsFor(tx: Tx) {
  const rows = await tx.select().from(appSettings).where(inArray(appSettings.key, [...SELLER_KEYS]));
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  return {
    name: resolveSetting("business_name", stored.get("business_name")),
    address: resolveSetting("business_address", stored.get("business_address")),
    gstin: resolveSetting("business_gstin", stored.get("business_gstin")),
    phone: resolveSetting("support_phone", stored.get("support_phone")),
    warrantyDays: resolveSetting("warranty_days", stored.get("warranty_days")),
  };
}

async function nextInvoiceSeq(tx: Tx, financialYear: string): Promise<number> {
  await tx.execute(sql`
    INSERT INTO invoice_counters (financial_year, last_seq) VALUES (${financialYear}, LAST_INSERT_ID(1))
    ON DUPLICATE KEY UPDATE last_seq = LAST_INSERT_ID(last_seq + 1)
  `);
  const [rows] = (await tx.execute(sql`SELECT LAST_INSERT_ID() AS seq`)) as unknown as [{ seq: number | string }[]];
  const seq = Number(rows[0]?.seq);
  if (!Number.isInteger(seq) || seq < 1) throw new Error("Could not allocate an invoice number");
  return seq;
}

/**
 * The booking's invoice, issued now (or the one it already has). `issuedAt` = when the money came
 * in. Never blocks the payment: lines that don't add up to the money are logged and no invoice is
 * issued (null) — staff see the booking without one.
 */
export async function issueInvoice(tx: Tx, booking: Booking, payment: PaidPayment, issuedAt: Date): Promise<Invoice | null> {
  const [existing] = await tx.select().from(invoices).where(eq(invoices.bookingId, booking.id)).limit(1);
  if (existing) return existing;

  const settings = await settingsFor(tx);
  const [category] = await tx
    .select({ nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi, rateCard: serviceCategories.rateCard })
    .from(serviceCategories)
    .where(eq(serviceCategories.id, booking.categoryId))
    .limit(1);
  const [estimate] =
    booking.approvedEstimatePaise === null
      ? []
      : await tx
          .select({ items: estimates.items })
          .from(estimates)
          .where(and(eq(estimates.bookingId, booking.id), eq(estimates.status, "approved")))
          .orderBy(desc(estimates.id))
          .limit(1);

  const source = {
    seller: { name: settings.name, address: settings.address, gstin: settings.gstin, phone: settings.phone },
    bookingCode: booking.code,
    service: { en: category?.nameEn ?? "", hi: category?.nameHi ?? "" },
    completedAt: booking.completedAt ?? issuedAt,
    cancelled: booking.status === "cancelled",
    inspectionFeePaise: booking.inspectionFeePaise,
    cancellationFeePaise: booking.cancellationFeePaise,
    approvedEstimatePaise: booking.approvedEstimatePaise,
    estimateItems: estimate?.items ?? null,
    rateCard: category?.rateCard ?? [],
    discountPaise: booking.discountPaise,
    couponCode: booking.coupon?.code ?? null,
    planReceipt: booking.customerPlanId ? planReceiptNo(booking.customerPlanId) : null,
    payment: { method: payment.method, paidTo: payment.paidTo, amountPaise: payment.amountPaise, paidAt: payment.paidAt },
    warrantyDays: settings.warrantyDays,
  };
  let details;
  try {
    details = buildInvoiceDetails(source);
  } catch (error) {
    console.error("[invoices] not issued", booking.id, error instanceof Error ? error.message : error);
    return null;
  }

  const financialYear = financialYearOf(issuedAt);
  const seq = await nextInvoiceSeq(tx, financialYear);
  const row: Invoice = {
    id: uuidv7(),
    bookingId: booking.id,
    paymentId: payment.id,
    number: formatInvoiceNumber(financialYear, seq),
    financialYear,
    seq,
    amountPaise: payment.amountPaise,
    details,
    issuedAt,
  };
  await tx.insert(invoices).values(row);
  return row;
}

/**
 * The invoice of a paid booking, issued now if it has none (paid before P7-T07). Callers check who
 * may read it first. NOT_FOUND for an unpaid booking or one without a received payment.
 */
export async function ensureInvoice(bookingId: string, now: Date = new Date()): Promise<Invoice> {
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking) throw new AppError("NOT_FOUND");
      const [existing] = await tx.select().from(invoices).where(eq(invoices.bookingId, bookingId)).limit(1);
      if (existing) return existing;
      if (booking.paymentStatus === "unpaid") throw new AppError("NOT_FOUND", "unpaid");
      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.bookingId, bookingId), inArray(payments.status, ["captured", "refunded"])))
        .orderBy(desc(payments.id))
        .limit(1);
      if (!payment) throw new AppError("NOT_FOUND", "no payment");
      const paidAt = payment.capturedAt ?? payment.createdAt;
      const invoice = await issueInvoice(tx, booking, { id: payment.id, amountPaise: payment.amountPaise, method: payment.method, paidTo: payment.paidTo, paidAt }, now);
      if (!invoice) throw new Error(`Invoice details don't match the payment for ${bookingId}`);
      return invoice;
    }),
  );
}
