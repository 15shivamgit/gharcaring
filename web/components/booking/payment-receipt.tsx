import { CheckCircle2, FileDown } from "lucide-react";
import type { PaymentReceipt as Receipt } from "@/lib/data/bookings";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { fmt } from "@/lib/i18n/format";
import { invoiceFileName } from "@/lib/invoices/details";
import { buttonVariants } from "@/components/ui/button";
import { InvoiceShare } from "./invoice-share";

/**
 * "Payment received" on the customer's booking (P3-T10, FR-C-18): amount, how it was paid, when,
 * the booking ID and what it was for. Under it the invoice (P7-T07): its number, Download (the
 * page's language) and Share where the phone can share files.
 */
export function PaymentReceipt({
  payment,
  code,
  inspectionFeePaise,
  approvedEstimatePaise,
  cancellationFeePaise,
  discount = null,
  plan = null,
  cancelled = false,
  refunds = null,
  bookingId,
  invoiceNumber,
  locale,
  t,
  ti,
}: {
  payment: Receipt;
  code: string;
  inspectionFeePaise: number;
  approvedEstimatePaise: number | null;
  cancellationFeePaise: number;
  /** A coupon's discount on this bill (P9-T01): shown as a minus line. */
  discount?: { code: string; paise: number } | null;
  /** A plan visit's receipt number GCP-… (P9-T09): the visit-fee line says the plan covers it. */
  plan?: string | null;
  /** A cancelled booking's late-cancel fee was paid: that is the only line (P7-T08). */
  cancelled?: boolean;
  /** Money given back / on its way back (P7-T08). */
  refunds?: { refundedPaise: number; pendingPaise: number } | null;
  bookingId: string;
  /** Null for a booking paid before invoices existed: the download issues it. */
  invoiceNumber: string | null;
  locale: Locale;
  t: Messages["bookings"]["payment"];
  ti: Messages["invoice"];
}) {
  const invoiceHref = `/api/bookings/${bookingId}/invoice?lang=${locale}`;
  const how =
    payment.method === "cash" ? t.viaCash : payment.method === "razorpay" ? t.viaOnline : payment.paidTo === "company" ? t.viaUpiCompany : t.viaUpiTechnician;
  const lines: [string, number][] = [
    ...(cancelled ? [] : [[plan ? fmt(ti.inspectionPlan, { receipt: plan }) : t.inspectionFee, inspectionFeePaise] as [string, number]]),
    ...(approvedEstimatePaise && !cancelled ? [[t.repair, approvedEstimatePaise] as [string, number]] : []),
    ...(cancellationFeePaise > 0 ? [[t.lateCancelFee, cancellationFeePaise] as [string, number]] : []),
    // A negative amount: the coupon's discount (P9-T01).
    ...(discount && discount.paise > 0 && !cancelled ? [[fmt(ti.discountCode, { code: discount.code }), -discount.paise] as [string, number]] : []),
  ];

  return (
    <section aria-labelledby="receipt-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="payment-receipt">
      <div className="flex items-start gap-3">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-green-700" />
        <div className="min-w-0 flex-1">
          <h2 id="receipt-title" className="font-semibold text-green-700">
            {t.received}
          </h2>
          <p className="text-2xl font-bold tabular-nums" data-testid="receipt-amount">
            {formatINR(payment.amountPaise, locale)}
          </p>
          <p className="text-sm" data-testid="receipt-method">
            {how}
          </p>
        </div>
      </div>
      <dl className="space-y-1.5 border-t border-border pt-3 text-sm">
        {lines.map(([label, paise]) => (
          <div key={label} className="flex items-baseline justify-between">
            <dt className="text-ink-muted">{label}</dt>
            <dd className={paise < 0 ? "text-green-700 tabular-nums" : "tabular-nums"}>{paise < 0 ? `−${formatINR(-paise, locale)}` : formatINR(paise, locale)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between border-t border-border pt-1.5">
          <dt className="text-ink-muted">{t.paidOn}</dt>
          <dd>{formatDateTimeIST(payment.createdAt, locale)}</dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-ink-muted">{t.bookingId}</dt>
          <dd className="font-semibold tabular-nums">{code}</dd>
        </div>
      </dl>
      {refunds && (refunds.refundedPaise > 0 || refunds.pendingPaise > 0) ? (
        <div className="space-y-1 border-t border-border pt-3 text-sm" data-testid="receipt-refunds">
          {refunds.refundedPaise > 0 ? <p className="font-semibold text-orange-700">{fmt(t.refunded, { amount: formatINR(refunds.refundedPaise, locale) })}</p> : null}
          {refunds.pendingPaise > 0 ? <p className="text-ink-muted">{fmt(t.refundPending, { amount: formatINR(refunds.pendingPaise, locale) })}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3" data-testid="invoice-actions">
        {invoiceNumber ? (
          <p className="w-full text-sm text-ink-muted" data-testid="invoice-number">
            {fmt(ti.label, { number: invoiceNumber })}
          </p>
        ) : null}
        <a href={invoiceHref} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="invoice-download">
          <FileDown aria-hidden="true" />
          {ti.download}
        </a>
        {invoiceNumber ? <InvoiceShare href={invoiceHref} fileName={invoiceFileName(invoiceNumber)} number={invoiceNumber} t={ti} /> : null}
      </div>
    </section>
  );
}
