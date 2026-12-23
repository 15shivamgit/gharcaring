import "server-only";
import { requireDb } from "@/lib/db/client";
import type { Actor } from "@/lib/auth/actor";
import { invoicesForGstExport, paymentRowsForExport, type GstInvoiceRow } from "@/lib/data/admin-payments";
import type { InvoiceLine } from "@/lib/invoices/details";
import { inr, type PaymentFilters } from "@/lib/payments/admin-filters";
import { writeAudit } from "@/lib/services/audit";
import { APP_TIME_ZONE } from "@/lib/utils/dates";
import { EXPORT_ROW_CAP } from "./bookings";
import { toCsv } from "./csv";

/*
 * Finance CSVs (AC-T15, 09 §6.5): fixed English column names, amounts "1234.00", IST dates Excel
 * reads, no customer name or phone. The GST month's columns are provisional until the CA confirms
 * them (Q11); until GharCare is GST-registered there is no tax, so taxable value = total.
 */

const PAYMENT_HEADERS = [
  "payment_id",
  "created_ist",
  "received_ist",
  "booking_code",
  "city",
  "method",
  "paid_to",
  "status",
  "amount_inr",
  "refunded_inr",
  "razorpay_order_id",
  "razorpay_payment_id",
  "invoice_no",
] as const;

const GST_HEADERS = [
  "invoice_no",
  "invoice_date",
  "booking_code",
  "service",
  "place_of_supply",
  "seller_gstin",
  "inspection_inr",
  "parts_inr",
  "labour_inr",
  "repair_inr",
  "late_cancel_inr",
  "discount_inr",
  "taxable_value_inr",
  "cgst_inr",
  "sgst_inr",
  "igst_inr",
  "total_inr",
  "payment_method",
  "paid_to",
  "refunded_inr",
] as const;

/** Every GharCare city is in Bihar (GST state code 10). */
export const PLACE_OF_SUPPLY = "10-Bihar";

const minuteIST = new Intl.DateTimeFormat("sv-SE", { timeZone: APP_TIME_ZONE, dateStyle: "short", timeStyle: "short" });
const dayIST = new Intl.DateTimeFormat("sv-SE", { timeZone: APP_TIME_ZONE, dateStyle: "short" });
const when = (d: Date | null) => (d ? minuteIST.format(d) : "");

export type FinanceExport = { filename: string; csv: string; rows: number; capped: boolean };

export async function exportPayments(actor: Actor, filters: PaymentFilters): Promise<FinanceExport> {
  const fetched = await paymentRowsForExport(actor, filters, EXPORT_ROW_CAP + 1);
  const capped = fetched.length > EXPORT_ROW_CAP;
  const rows = capped ? fetched.slice(0, EXPORT_ROW_CAP) : fetched;
  const csv = toCsv(
    PAYMENT_HEADERS,
    rows.map((r) => [
      r.id,
      when(r.createdAt),
      when(r.capturedAt),
      r.bookingCode,
      r.city,
      r.method,
      r.paidTo,
      r.status,
      inr(r.amountPaise),
      inr(r.refundedPaise),
      r.razorpayOrderId,
      r.razorpayPaymentId,
      r.invoiceNumber,
    ]),
  );
  const range = filters.q ? "search" : `${filters.from}-to-${filters.to}`;
  await writeAudit(requireDb(), actor, {
    action: "payment.export",
    targetTable: "payments",
    payload: { q: filters.q || null, method: filters.method, status: filters.status, from: filters.from, to: filters.to, rows: rows.length },
  });
  return { filename: `gharcare-payments-${range}.csv`, csv, rows: rows.length, capped };
}

/** The invoice's frozen lines added up by kind. */
export function linesByKind(lines: readonly InvoiceLine[]): Record<InvoiceLine["kind"], number> {
  const sums = { inspection: 0, part: 0, labour: 0, repair: 0, late_cancel: 0, discount: 0 };
  for (const line of lines) sums[line.kind] += line.amount_paise;
  return sums;
}

export function gstRow(r: GstInvoiceRow): (string | number | null)[] {
  const k = linesByKind(r.details.lines);
  return [
    r.number,
    dayIST.format(r.issuedAt),
    r.bookingCode,
    r.details.service.en,
    PLACE_OF_SUPPLY,
    r.details.seller.gstin,
    inr(k.inspection),
    inr(k.part),
    inr(k.labour),
    inr(k.repair),
    inr(k.late_cancel),
    inr(k.discount),
    inr(r.amountPaise),
    inr(0),
    inr(0),
    inr(0),
    inr(r.amountPaise),
    r.details.payment.method,
    r.details.payment.paidTo,
    inr(r.refundedPaise),
  ];
}

export async function exportGstMonth(actor: Actor, month: string): Promise<FinanceExport> {
  const fetched = await invoicesForGstExport(actor, month, EXPORT_ROW_CAP + 1);
  const capped = fetched.length > EXPORT_ROW_CAP;
  const rows = capped ? fetched.slice(0, EXPORT_ROW_CAP) : fetched;
  const csv = toCsv(GST_HEADERS, rows.map(gstRow));
  await writeAudit(requireDb(), actor, { action: "invoice.export", targetTable: "invoices", payload: { month, rows: rows.length } });
  return { filename: `gharcare-gst-${month}.csv`, csv, rows: rows.length, capped };
}
