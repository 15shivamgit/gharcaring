import type { ReactNode } from "react";
import Link from "next/link";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";
import type { ReportFilters } from "@/lib/reports/filters";
import type { FunnelGroup, FunnelStep } from "@/lib/reports/funnel";
import { Button } from "@/components/ui/button";

/*
 * The report pages' parts (P8-T14, 09 §6.7): server-rendered, no client JS, no chart library — bars
 * are CSS widths with the numbers printed next to them.
 */

type R = Messages["admin"]["rp"];
export type ReportKind = "funnel" | "ops";

const field = "h-10 rounded-md border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

export function ReportTabs({ locale, current, showOps, r }: { locale: Locale; current: ReportKind; showOps: boolean; r: R }) {
  const tabs: ReportKind[] = showOps ? ["funnel", "ops"] : ["funnel"];
  return (
    <nav aria-label={r.tabsLabel}>
      <ul className="flex flex-wrap gap-2">
        {tabs.map((key) => (
          <li key={key}>
            <Link
              href={`/${locale}/admin/reports/${key}`}
              aria-current={key === current ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border-2 px-4 text-sm font-semibold",
                key === current ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink hover:border-navy-700",
              )}
            >
              {r.tabs[key]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Select({ name, label, all, value, options }: { name: string; label: string; all: string; value: string | null; options: readonly { value: string; label: string }[] }) {
  return (
    <label className="space-y-1 text-xs font-medium text-ink-muted">
      <span className="block">{label}</span>
      <select name={name} defaultValue={value ?? ""} className={field}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The filters as a plain GET form. */
export function ReportFilterForm({
  kind,
  filters,
  today,
  cities,
  services,
  sources,
  t,
}: {
  kind: ReportKind;
  filters: ReportFilters;
  today: string;
  cities: readonly string[];
  services: readonly { value: string; label: string }[];
  sources: readonly string[];
  t: Messages;
}) {
  const f = t.admin.rp.filters;
  return (
    <form method="get" aria-label={f.label} className="flex flex-wrap items-end gap-3 rounded-(--radius-lg) border border-border bg-surface p-3" data-testid="report-filters">
      <label className="space-y-1 text-xs font-medium text-ink-muted">
        <span className="block">{f.from}</span>
        <input type="date" name="from" defaultValue={filters.from} max={today} className={field} />
      </label>
      <label className="space-y-1 text-xs font-medium text-ink-muted">
        <span className="block">{f.to}</span>
        <input type="date" name="to" defaultValue={filters.to} max={today} className={field} />
      </label>
      {cities.length > 1 ? <Select name="city" label={f.city} all={f.allCities} value={filters.city} options={cities.map((c) => ({ value: c, label: c }))} /> : null}
      <Select name="service" label={f.service} all={f.allServices} value={filters.service} options={services} />
      {kind === "funnel" ? (
        <>
          <Select name="source" label={f.source} all={f.allSources} value={filters.source} options={sources.map((s) => ({ value: s, label: s }))} />
          <Select
            name="lang"
            label={f.locale}
            all={f.allLocales}
            value={filters.locale}
            options={(["en", "hi"] as const).map((l) => ({ value: l, label: t.admin.cu.languages[l] }))}
          />
        </>
      ) : (
        <Select
          name="bookingSource"
          label={f.bookingSource}
          all={f.allBookingSources}
          value={filters.bookingSource}
          options={(["app", "phone", "whatsapp", "walk_in"] as const).map((s) => ({ value: s, label: t.admin.bk.sources[s] }))}
        />
      )}
      <Button type="submit" size="sm" variant="outline" className="h-10">
        {f.apply}
      </Button>
    </form>
  );
}

export function ReportCard({ id, title, testId, children, className }: { id: string; title: string; testId: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0 space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4", className)} data-testid={testId}>
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

const pct = (value: number | null, none: string) => (value === null ? none : `${value}%`);

/** The funnel as a table whose first column carries a bar (width = share of the first step). */
export function FunnelTable({ steps, r }: { steps: readonly FunnelStep[]; r: R }) {
  const c = r.funnelCols;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-xl text-sm" data-testid="funnel-table">
        <thead>
          <tr className="border-b border-border text-left text-xs text-ink-muted uppercase">
            <th scope="col" className="py-2 pr-3 font-semibold">
              {c.stage}
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              {c.visitors}
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              {c.ofStart}
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              {c.fromPrev}
            </th>
            <th scope="col" className="py-2 text-right font-semibold">
              {c.dropOff}
            </th>
          </tr>
        </thead>
        <tbody>
          {steps.map((s) => (
            <tr key={s.stage} className="border-b border-border last:border-0" data-stage={s.stage}>
              <th scope="row" className="py-2 pr-3 text-left font-medium">
                <span className="block">{r.stages[s.stage]}</span>
                <span className="mt-1 block h-2.5 rounded-full bg-navy-50" aria-hidden="true">
                  <span className="block h-full rounded-full bg-navy-700" style={{ width: `${s.ofStart ?? 0}%` }} />
                </span>
              </th>
              <td className="py-2 pr-3 text-right font-semibold tabular-nums" data-cell="n">
                {s.n}
              </td>
              <td className="py-2 pr-3 text-right tabular-nums">{pct(s.ofStart, r.none)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{pct(s.fromPrev, r.none)}</td>
              <td className={cn("py-2 text-right tabular-nums", s.dropOff !== null && s.dropOff > 0 && "text-red-600")} data-cell="drop">
                {pct(s.dropOff, r.none)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Visitors → confirmed by one dimension. */
export function GroupTable({ rows, nameOf, r, testId }: { rows: readonly FunnelGroup[]; nameOf: (key: string) => string; r: R; testId: string }) {
  const c = r.groupCols;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid={testId}>
        <thead>
          <tr className="border-b border-border text-left text-xs text-ink-muted uppercase">
            <th scope="col" className="py-2 pr-3 font-semibold">
              {c.name}
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              {c.visitors}
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              {c.confirmed}
            </th>
            <th scope="col" className="py-2 text-right font-semibold">
              {c.conversion}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.key} className="border-b border-border last:border-0" data-row={g.key}>
              <th scope="row" className="py-2 pr-3 text-left font-medium">
                {nameOf(g.key)}
              </th>
              <td className="py-2 pr-3 text-right tabular-nums">{g.viewed}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{g.confirmed}</td>
              <td className="py-2 text-right font-semibold tabular-nums">{pct(g.conversion, r.none)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A big number with a label and a hint. */
export function Fact({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId: string }) {
  return (
    <div className="rounded-(--radius-lg) border border-border bg-surface p-3" data-testid={testId}>
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      {hint ? <p className="text-xs text-ink-muted">{hint}</p> : null}
    </div>
  );
}

export const minutesText = (n: number | null, r: R) => (n === null ? r.none : fmt(r.minutes, { n }));
