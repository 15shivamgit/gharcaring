import { CheckCircle2 } from "lucide-react";
import type { PaymentReceipt as Receipt } from "@/lib/data/bookings";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";

/**
 * "Payment received" on the customer's booking (P3-T10, FR-C-18): amount, how it was paid, when,
 * the booking ID and what it was for. The PDF invoice comes in Phase 7.
 */
export function PaymentReceipt({
  payment,
  code,
  inspectionFeePaise,
  approvedEstimatePaise,
  cancellationFeePaise,
  locale,
  t,
}: {
  payment: Receipt;
  code: string;
  inspectionFeePaise: number;
  approvedEstimatePaise: number | null;
  cancellationFeePaise: number;
  locale: Locale;
  t: Messages["bookings"]["payment"];
}) {
  const how =
    payment.method === "cash" ? t.viaCash : payment.method === "razorpay" ? t.viaOnline : payment.paidTo === "company" ? t.viaUpiCompany : t.viaUpiTechnician;
  const lines: [string, number][] = [
    [t.inspectionFee, inspectionFeePaise],
    ...(approvedEstimatePaise ? [[t.repair, approvedEstimatePaise] as [string, number]] : []),
    ...(cancellationFeePaise > 0 ? [[t.lateCancelFee, cancellationFeePaise] as [string, number]] : []),
  ];

  return (
    <section aria-labelledby="receipt-title" className="space-y-3 rounded-[var(--radius-lg)] border border-border bg-surface p-4" data-testid="payment-receipt">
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
            <dd className="tabular-nums">{formatINR(paise, locale)}</dd>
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
    </section>
  );
}
