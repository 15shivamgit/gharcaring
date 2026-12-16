import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listPayoutsDue, listRecentPayouts } from "@/lib/data/payouts";
import { exportPayoutsAction, recordPayoutAction } from "@/lib/actions/admin-payouts";
import { PAYOUT_TABS, parsePayoutTab, parseUntil } from "@/lib/payouts/rules";
import { formatDateTimeIST, formatDayIST, todayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { ExportMenu } from "@/components/admin/kit/export-menu";
import { PayoutRowForm } from "@/components/admin/payout-row-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.po.title} · ${t.admin.title}` };
}

const field = "h-10 rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none";

/**
 * Payouts (P7-T06, 09 §6.5): what each partner is due for jobs up to a cut-off (default last
 * Sunday), a "Mark paid / received" form per row, recent payouts and the CSV. `payout.manage`.
 */
export default async function AdminPayoutsPage({ searchParams }: PageProps<"/[locale]/admin/payouts">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("payout.manage", locale);
  const now = new Date();
  const until = parseUntil(query.until, now);
  const tab = parsePayoutTab(query.tab);
  const q = typeof query.q === "string" ? query.q.slice(0, 60) : "";
  const [due, recent] = await Promise.all([listPayoutsDue(session.actor, { until, tab, q }), listRecentPayouts(session.actor)]);
  const p = t.admin.po;
  const money = (paise: number) => formatINR(paise, locale);
  const base = `/${locale}/admin/payouts`;
  const href = (next: Record<string, string>) => `${base}?${new URLSearchParams({ until, ...(q ? { q } : {}), ...next }).toString()}`;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{p.title}</h1>
        <ExportMenu
          action={exportPayoutsAction}
          query={{ until, tab, q }}
          labels={{ exportCsv: p.exportCsv, exporting: p.exporting, exported: p.exported, exportCapped: p.exportCapped, exportFailed: p.exportFailed }}
        />
      </div>
      <p className="text-sm text-ink-muted">{p.intro}</p>

      <form method="get" action={base} aria-label={p.filtersLabel} className="flex flex-wrap items-end gap-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        <input type="hidden" name="tab" value={tab} />
        <label className="space-y-1 text-xs font-medium text-ink-muted">
          <span className="block">{p.until}</span>
          <input type="date" name="until" defaultValue={until} max={todayIST(now)} className={field} data-testid="payouts-until" />
        </label>
        <label className="min-w-48 flex-1 space-y-1 text-xs font-medium text-ink-muted">
          <span className="block">{p.search}</span>
          <input type="search" name="q" defaultValue={q} placeholder={p.searchPlaceholder} className={cn(field, "w-full")} />
        </label>
        <Button type="submit" size="sm" variant="outline" className="h-10">
          {p.apply}
        </Button>
      </form>

      <p className="flex flex-wrap gap-x-6 gap-y-1 font-semibold" data-testid="payouts-summary">
        <span className="text-green-700">{fmt(p.summaryPay, { n: due.toPay.partners, amount: money(due.toPay.paise) })}</span>
        <span className="text-amber-800">{fmt(p.summaryCollect, { n: due.toCollect.partners, amount: money(due.toCollect.paise) })}</span>
      </p>

      <nav aria-label={p.tabsLabel} className="grid max-w-md grid-cols-3 gap-1 rounded-(--radius-lg) bg-navy-50 p-1">
        {PAYOUT_TABS.map((key) => (
          <Link
            key={key}
            href={href({ tab: key })}
            aria-current={key === tab ? "page" : undefined}
            className={cn(
              "flex min-h-10 items-center justify-center rounded-[10px] px-2 text-sm font-semibold",
              key === tab ? "bg-surface text-navy-700 shadow-sm dark:bg-navy-100" : "text-ink-muted hover:text-ink",
            )}
          >
            {p.tabs[key]}
          </Link>
        ))}
      </nav>

      {due.rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted" data-testid="payouts-empty">
          {fmt(p.empty[tab], { date: formatDayIST(until, locale) })}
        </p>
      ) : (
        <ul className="space-y-3" data-testid="payouts-list">
          {due.rows.map((r) => (
            <li key={r.mechanicId} className="grid gap-4 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid-cols-[1fr_1.4fr]" data-testid="payout-row">
              <div className="min-w-0 space-y-1">
                <Link href={`/${locale}/admin/partners/${r.mechanicId}`} className="font-semibold text-navy-700 hover:underline" data-testid="payout-partner">
                  {r.name ?? p.noName}
                </Link>
                <p className="text-sm text-ink-muted">
                  {r.phone}
                  {r.city ? ` · ${r.city}` : ""}
                </p>
                <p className="text-sm">{r.upiId ? fmt(p.upi, { id: r.upiId }) : <span className="text-ink-muted">{p.noUpi}</span>}</p>
                {r.bankLast4 ? (
                  <p className="text-sm text-ink-muted">{fmt(p.bank, { name: r.bankAccountName ?? "", last4: r.bankLast4, ifsc: r.bankIfsc ?? "" })}</p>
                ) : null}
                <p className="pt-1">
                  <span className={cn("text-sm font-medium", r.duePaise > 0 ? "text-green-700" : "text-amber-800")}>{r.duePaise > 0 ? p.duePay : p.dueCollect}</span>{" "}
                  <span className="text-xl font-bold tabular-nums" data-testid="payout-due">
                    {money(Math.abs(r.duePaise))}
                  </span>
                </p>
                {r.balancePaise !== r.duePaise ? <p className="text-xs text-ink-muted">{fmt(p.balanceNow, { amount: money(r.balancePaise) })}</p> : null}
              </div>
              <PayoutRowForm
                key={`${r.mechanicId}:${r.duePaise}`}
                mechanicId={r.mechanicId}
                until={until}
                duePaise={r.duePaise}
                dueText={money(Math.abs(r.duePaise))}
                action={recordPayoutAction}
                t={p}
                te={t.errors}
              />
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="recent-payouts" className="space-y-2">
        <h2 id="recent-payouts" className="text-lg font-semibold">
          {p.recentTitle}
        </h2>
        {recent.length === 0 ? (
          <p className="text-sm text-ink-muted">{p.recentEmpty}</p>
        ) : (
          <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
            <table className="w-full min-w-180 text-left text-sm" data-testid="payouts-recent">
              <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3">{p.colDate}</th>
                  <th scope="col" className="px-4 py-3">{p.colPartner}</th>
                  <th scope="col" className="px-4 py-3">{p.colDirection}</th>
                  <th scope="col" className="px-4 py-3 text-right">{p.colAmount}</th>
                  <th scope="col" className="px-4 py-3">{p.colReference}</th>
                  <th scope="col" className="px-4 py-3">{p.colBy}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateTimeIST(r.createdAt, locale)}</td>
                    <td className="px-4 py-3">{r.name ?? p.noName}</td>
                    <td className="px-4 py-3">{r.amountPaise < 0 ? p.paid : p.received}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{money(Math.abs(r.amountPaise))}</td>
                    <td className="px-4 py-3 font-mono text-xs">{r.reference}</td>
                    <td className="px-4 py-3">{r.byName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
