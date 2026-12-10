import Link from "next/link";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import type { FlagKey, Metrics, RawCounts, Thresholds } from "@/lib/partners/performance";
import { cn } from "@/lib/utils/cn";

type Q = Messages["admin"]["quality"];

/** The metrics in the order the spec lists them (09 §6.3); complaints are shown as "—" until P8-T03. */
export const METRIC_ROWS = ["acceptance", "responseSeconds", "drop", "onTime", "rating", "complaints", "revisit", "outOfRange", "jobs"] as const;
export type MetricRow = (typeof METRIC_ROWS)[number];

const FLAG_OF: Partial<Record<MetricRow, FlagKey>> = { acceptance: "acceptance", drop: "drop", onTime: "onTime", rating: "rating", outOfRange: "outOfRange" };

export function isFlagged(row: MetricRow, flags: readonly FlagKey[]): boolean {
  const flag = FLAG_OF[row];
  return flag !== undefined && flags.includes(flag);
}

/** One value as shown: "82%", "45 s" / "2 min 5 s", "4.3", a count, or "—". */
export function metricText(row: MetricRow, m: Metrics | null, t: Q): string {
  if (!m || row === "complaints") return "—";
  const value = m[row];
  if (value === null) return "—";
  switch (row) {
    case "responseSeconds":
      return value < 60 ? fmt(t.seconds, { n: value }) : fmt(t.minutes, { m: Math.floor(value / 60), s: value % 60 });
    case "rating":
      return value.toFixed(1);
    case "outOfRange":
    case "jobs":
      return String(value);
    default:
      return `${value}%`;
  }
}

/** A value past its threshold: red and bold, with the words for screen readers. */
export function MetricValue({ row, metrics, flags, t }: { row: MetricRow; metrics: Metrics | null; flags: readonly FlagKey[]; t: Q }) {
  const flagged = isFlagged(row, flags);
  return (
    <span className={cn("tabular-nums", flagged && "font-bold text-red-600")} data-flagged={flagged || undefined}>
      {metricText(row, metrics, t)}
      {flagged ? <span className="sr-only"> ({t.below})</span> : null}
    </span>
  );
}

/** The partner page's Performance section (AC-T06): each metric next to the city average. */
export function PartnerPerformance({
  metrics,
  counts,
  flags,
  cityAverage,
  city,
  thresholds,
  settingsHref,
  t,
}: {
  metrics: Metrics;
  counts: RawCounts;
  flags: readonly FlagKey[];
  cityAverage: Metrics | null;
  city: string | null;
  thresholds: Thresholds;
  /** The Quality settings tab, for staff who may change thresholds. */
  settingsHref: string | null;
  t: Q;
}) {
  return (
    <section aria-labelledby="partner-performance" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="partner-performance">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="partner-performance" className="font-semibold">
          {t.perfTitle}
        </h2>
        {settingsHref ? (
          <Link href={settingsHref} className="text-sm font-medium text-navy-700 hover:underline">
            {t.thresholds}
          </Link>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-ink-muted">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t.metric}
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">
                {t.them}
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                {city ? fmt(t.cityAverage, { city }) : t.avgNone}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {METRIC_ROWS.map((row) => (
              <tr key={row} data-metric={row}>
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  {t.long[row]}
                </th>
                <td className="py-2 pr-3 text-right">
                  <MetricValue row={row} metrics={metrics} flags={flags} t={t} />
                </td>
                <td className="py-2 text-right text-ink-muted tabular-nums">{metricText(row, cityAverage, t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-muted">
        {fmt(t.counts, { offers: counts.offers, assigned: counts.assigned, arrivals: counts.arrivals, ratings: counts.ratings, min: thresholds.minSample })}
      </p>
      <p className="text-xs text-ink-muted">{t.complaintsLater}</p>
    </section>
  );
}
