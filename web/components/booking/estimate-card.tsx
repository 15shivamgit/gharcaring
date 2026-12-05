import type { EstimateView } from "@/lib/data/bookings";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";

/**
 * The repair estimate as both parties see it (P3-T09, 06 §6): lines (rate-card names in the
 * viewer's language), "Above usual range" tags, the technician's note, and repair total +
 * inspection fee = total to pay. A rejected estimate says only the fee is due.
 */
export function EstimateCard({
  estimate,
  inspectionFeePaise,
  locale,
  t,
}: {
  estimate: EstimateView;
  inspectionFeePaise: number;
  locale: Locale;
  t: Messages["estimate"];
}) {
  const fee = formatINR(inspectionFeePaise, locale);
  const rejected = estimate.status === "rejected";
  const badge = {
    pending: { label: t.statusPending, className: "bg-amber-100 text-amber-800" },
    approved: { label: t.statusApproved, className: "bg-green-50 text-green-700" },
    rejected: { label: t.statusRejected, className: "bg-red-50 text-red-600" },
  }[estimate.status];

  return (
    <section
      aria-labelledby="estimate-title"
      className={cn("space-y-3 rounded-[var(--radius-lg)] border bg-surface p-4", estimate.status === "pending" ? "border-2 border-navy-700" : "border-border")}
      data-testid="estimate-card"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="estimate-title" className="font-semibold">
          {t.title}
        </h2>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", badge.className)} data-testid="estimate-status">
          {badge.label}
        </span>
      </div>

      <ul className="divide-y divide-border">
        {estimate.items.map((item, i) => (
          <li key={i} className="flex items-start justify-between gap-3 py-2" data-testid="estimate-line">
            <div className="min-w-0">
              <p className="font-medium">{item.label ? item.label[locale] : item.name}</p>
              <p className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                {item.kind === "part" ? t.part : t.labour}
                {item.above_range ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800" data-testid="above-range">
                    {t.aboveRange}
                  </span>
                ) : null}
              </p>
            </div>
            <p className="font-semibold whitespace-nowrap tabular-nums">{formatINR(item.amount_paise, locale)}</p>
          </li>
        ))}
      </ul>

      {estimate.note ? (
        <p className="rounded-[var(--radius-md)] bg-navy-50 p-3 text-sm">
          <span className="font-semibold">{t.note}:</span> {estimate.note}
        </p>
      ) : null}

      <dl className="space-y-1.5 border-t border-border pt-3 text-sm">
        <div className="flex items-baseline justify-between">
          <dt>{t.repairTotal}</dt>
          <dd className={cn("font-semibold tabular-nums", rejected && "text-ink-muted line-through")}>{formatINR(estimate.totalPaise, locale)}</dd>
        </div>
        {rejected ? null : (
          <>
            <div className="flex items-baseline justify-between">
              <dt>{t.inspectionFee}</dt>
              <dd className="font-semibold tabular-nums">{fee}</dd>
            </div>
            <div className="flex items-baseline justify-between text-base">
              <dt className="font-bold">{t.totalToPay}</dt>
              <dd className="font-bold tabular-nums" data-testid="estimate-total-to-pay">
                {formatINR(estimate.totalPaise + inspectionFeePaise, locale)}
              </dd>
            </div>
            <p className="text-xs text-ink-muted">{fmt(t.includesFee, { fee })}</p>
          </>
        )}
      </dl>

      {rejected ? (
        <p className="rounded-[var(--radius-md)] bg-orange-50 p-3 text-sm font-medium text-orange-700">{fmt(t.rejectedDue, { fee })}</p>
      ) : null}
    </section>
  );
}
