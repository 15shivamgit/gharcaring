import Link from "next/link";
import { ChevronRight, Clock, Wallet } from "lucide-react";
import type { MyEarnings } from "@/lib/data/ledger";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { barPercent, EARNINGS_PERIODS, methodKey } from "@/lib/partner/earnings";
import { payoutCutoffOf } from "@/lib/payouts/rules";
import { formatDateIST, formatDateTimeIST, formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { ServiceIcon } from "@/components/shared/service-icon";

/**
 * The partner's earnings (P7-T05, FR-M-14, 08 §1.4.1). A Server Component: no client JS — the
 * period tabs are links and the 7-day chart is plain bars.
 */
export function EarningsView({ data, locale, t }: { data: MyEarnings; locale: Locale; t: Messages }) {
  const e = t.partner.earnings;
  const money = (paise: number) => formatINR(paise, locale);
  const totals = data.totals[data.period];
  const base = `/${locale}/partner/earnings`;
  const owed = data.balancePaise > 0 ? "owesYou" : data.balancePaise < 0 ? "youOwe" : "settled";
  // The chart closes the left column, but with only a few jobs it opens the right one instead, so the
  // short jobs list doesn't leave a tall blank beside the chart. DOM (phone) order is the same either way.
  const chartLeft = data.jobs.length >= 3;
  const chart = (
    <section aria-labelledby="earnings-chart" className="space-y-2">
      <h2 id="earnings-chart" className="font-semibold">
        {e.chartTitle}
      </h2>
      <ul className="space-y-1.5 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="earnings-chart">
        {data.days.map((d) => (
          <li key={d.date} className="flex items-center gap-2 text-sm" aria-label={fmt(e.chartAria, { day: formatDayIST(d.date, locale), amount: money(d.sharePaise) })}>
            <span aria-hidden="true" className="w-24 shrink-0 whitespace-nowrap text-ink-muted">
              {formatDayIST(d.date, locale)}
            </span>
            <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-navy-50">
              <span className="block h-full rounded-full bg-green-600" style={{ width: `${barPercent(d.sharePaise, data.days)}%` }} />
            </span>
            <span aria-hidden="true" className="w-20 shrink-0 text-right font-medium tabular-nums">
              {money(d.sharePaise)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    // Wide screens: balance, period, totals and the 7-day chart on the left; jobs and payouts on the right
    // (the chart moves to the top of the right column while there are only a few jobs).
    <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
      <div className="space-y-5">
        <section
          aria-label={e.balanceLabel}
          data-testid="earnings-balance"
          data-state={owed}
          className={cn(
            "space-y-1 rounded-(--radius-lg) p-4",
            owed === "owesYou" && "bg-green-50 text-green-700",
            owed === "youOwe" && "bg-amber-100 text-amber-800",
            owed === "settled" && "bg-navy-50 text-navy-700",
          )}
        >
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Wallet aria-hidden="true" className="size-4" />
            {owed === "settled" ? e.settled : e[owed]}
          </p>
          {owed === "settled" ? null : (
            <>
              <p className="text-3xl font-bold tabular-nums" data-testid="earnings-balance-amount">
                {money(Math.abs(data.balancePaise))}
              </p>
              <p className="text-sm">
                {owed === "owesYou" ? e.owesYouWhy : e.youOweWhy} {e.settleNext}
              </p>
            </>
          )}
        </section>

        {data.unpaid.jobs > 0 ? (
          <p className="flex items-start gap-2 rounded-(--radius-lg) border border-border bg-surface p-3 text-sm text-ink-muted" data-testid="earnings-unpaid">
            <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {fmt(e.unpaid, { jobs: data.unpaid.jobs, amount: money(data.unpaid.amountPaise) })}
          </p>
        ) : null}

        <nav aria-label={e.periodsLabel} className="grid grid-cols-3 gap-1 rounded-(--radius-lg) bg-navy-50 p-1">
          {EARNINGS_PERIODS.map((key) => (
            <Link
              key={key}
              href={key === "today" ? base : `${base}?period=${key}`}
              aria-current={key === data.period ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center rounded-[10px] px-2 text-sm font-semibold",
                key === data.period ? "bg-surface text-navy-700 shadow-sm dark:bg-navy-100" : "text-ink-muted hover:text-ink",
              )}
            >
              {e.periods[key]}
            </Link>
          ))}
        </nav>

        <section className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="earnings-summary">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Stat label={e.jobsCount} value={String(totals.jobs)} testId="earnings-jobs" />
            <Stat label={e.collected} value={money(totals.amountPaise)} testId="earnings-amount" />
            <Stat label={e.commission} value={totals.commissionPaise ? `−${money(totals.commissionPaise)}` : money(0)} testId="earnings-commission" />
            <Stat label={e.share} value={money(totals.sharePaise)} testId="earnings-share" strong />
          </dl>
          {totals.jobs > 0 ? (
            <p className="border-t border-border pt-3 text-sm text-ink-muted" data-testid="earnings-holders">
              {fmt(e.holders, { kept: money(totals.keptPaise), company: money(totals.companyPaise) })}
            </p>
          ) : null}
        </section>

        {chartLeft ? chart : null}
      </div>

      <div className="space-y-5">
        {chartLeft ? null : chart}
        <section aria-labelledby="earnings-jobs-title" className="space-y-2">
          <h2 id="earnings-jobs-title" className="font-semibold">
            {e.jobsTitle}
          </h2>
          {data.jobs.length === 0 ? (
            <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-5 text-center text-ink-muted" data-testid="earnings-jobs-empty">
              {e.jobsEmpty}
            </p>
          ) : (
            <ul className="space-y-2" data-testid="earnings-job-list">
              {data.jobs.map((j) => (
                <li key={j.paymentId}>
                  <Link
                    href={`/${locale}/partner/jobs/${j.bookingId}`}
                    data-testid="earnings-job"
                    className="flex items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-3 transition-colors hover:border-navy-100 hover:bg-navy-50"
                  >
                    <ServiceIcon icon={j.category.icon} className="size-10 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{locale === "hi" ? j.category.nameHi : j.category.nameEn}</p>
                      <p className="text-xs text-ink-muted">
                        {j.bookingCode} · {formatDateTimeIST(j.paidAt, locale)}
                      </p>
                      <p className="text-sm text-ink-muted">
                        {fmt(e.jobLine, { amount: money(j.amountPaise), method: e.method[methodKey(j.method, j.paidTo)] })}
                        {j.discountPaise ? <span className="whitespace-nowrap">{` · ${fmt(e.couponCredit, { amount: money(j.discountPaise) })}`}</span> : null}
                        {j.planPaise ? <span className="whitespace-nowrap">{` · ${fmt(e.planPay, { amount: money(j.planPaise) })}`}</span> : null}
                        {j.commissionPaise ? (
                          <>
                            {` · ${e.commission} `}
                            {/* Keeps "−₹819.80" on one line (it broke after the minus in Hindi). */}
                            <span className="whitespace-nowrap">−{money(j.commissionPaise)}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs text-ink-muted">{e.share}</p>
                      <p className="font-bold text-green-700 tabular-nums" data-testid="earnings-job-share">
                        {money(j.sharePaise)}
                      </p>
                    </div>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {totals.jobs > data.jobs.length ? <p className="text-center text-sm text-ink-muted">{fmt(e.latestShown, { n: data.jobs.length })}</p> : null}
        </section>

        <section aria-labelledby="earnings-settlements" className="space-y-2">
          <h2 id="earnings-settlements" className="font-semibold">
            {e.settlementsTitle}
          </h2>
          {data.settlements.length === 0 ? (
            <p className="text-sm text-ink-muted" data-testid="earnings-settlements-empty">
              {e.settlementsEmpty}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface" data-testid="earnings-settlements">
              {data.settlements.map((s) => {
                const cutoff = s.entryType === "payout" ? payoutCutoffOf(s.note) : null;
                const note = cutoff ? fmt(e.payoutUpTo, { date: formatDayIST(cutoff, locale) }) : s.note;
                return (
                  <li key={s.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {s.entryType === "scrap_margin"
                          ? fmt(e.scrapMargin, { code: s.bookingCode ?? "—" })
                          : s.entryType === "adjustment"
                            ? e.adjustment
                            : s.amountPaise < 0
                              ? e.paidToYou
                              : e.paidByYou}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {formatDateIST(s.createdAt, locale)}
                        {note ? ` · ${note}` : ""}
                      </p>
                    </div>
                    <p className="shrink-0 font-semibold tabular-nums" data-testid="earnings-settlement-amount">
                      {/* A payout's direction is in its label; an adjustment shows + (for you) or − (against). */}
                      {s.entryType === "adjustment" || s.entryType === "scrap_margin" ? (s.amountPaise < 0 ? "−" : "+") : ""}
                      {money(Math.abs(s.amountPaise))}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, testId, strong = false }: { label: string; value: string; testId: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className={cn("tabular-nums", strong ? "text-xl font-bold text-green-700" : "text-lg font-semibold")} data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}
