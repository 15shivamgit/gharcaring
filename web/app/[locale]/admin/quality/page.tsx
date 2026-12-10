import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { listActiveAreas } from "@/lib/data/areas";
import { listPartnerQuality } from "@/lib/data/mechanic-performance";
import { isPaused, parseQualityQuery, qualityHref, sortQualityRows, type QualitySort } from "@/lib/partners/performance";
import { MetricValue, metricText, type MetricRow } from "@/components/admin/partner-performance";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.quality.title} · ${t.admin.title}` };
}

/** The metric columns of the list (complaints come with P8-T03). */
const COLUMNS = ["jobs", "acceptance", "responseSeconds", "drop", "onTime", "rating", "revisit", "outOfRange"] as const satisfies readonly (MetricRow & QualitySort)[];

/**
 * The Quality list (AC-T06, 09 §6.3): approved technicians in the staff member's cities with their
 * 30-day metrics, values past the thresholds marked, a city-average row, columns that sort by URL,
 * a city filter and "Only below thresholds" (the dashboard's Needs attention links here).
 */
export default async function AdminQualityPage({ searchParams }: PageProps<"/[locale]/admin/quality">) {
  const [t, locale, params] = await Promise.all([getDictionary(), getLocale(), searchParams]);
  const session = await requirePermission("partner.view", locale); // session first: keeps the build away from the DB
  const { actor } = session;
  const q = parseQualityQuery(params);
  const cities = cityScope(actor) ?? [...new Set((await listActiveAreas()).map((a) => a.city))].sort();
  const city = q.city && hasPermission(actor, "partner.view", q.city) ? q.city : null;
  const { rows, cityAverages } = await listPartnerQuality(actor, { city });
  const now = new Date();
  const flaggedCount = rows.filter((r) => r.flags.length > 0).length;
  const shown = sortQualityRows(
    rows.filter((r) => !q.flagged || r.flags.length > 0),
    q.sort,
    q.dir,
  );
  const averages = [...cityAverages].filter(([key]) => rows.some((r) => (r.city ?? "") === key)).sort(([a], [b]) => a.localeCompare(b));
  const t2 = t.admin.quality;
  const base = `/${locale}/admin/quality`;
  const current = { ...q, city };

  const header = (sort: QualitySort, label: string, align = "text-right") => (
    <th scope="col" className={cn("px-2 py-2 font-medium whitespace-nowrap", align)} aria-sort={q.sort === sort ? (q.dir === "asc" ? "ascending" : "descending") : undefined}>
      <Link href={qualityHref(base, current, sort)} className="text-navy-700 hover:underline" data-sort={sort}>
        {label}
        {q.sort === sort ? <span aria-hidden="true">{q.dir === "asc" ? " ▲" : " ▼"}</span> : null}
      </Link>
    </th>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t2.title}</h1>
        <p className="text-sm text-ink-muted">{t2.intro}</p>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3" data-testid="quality-filters">
        <input type="hidden" name="sort" value={q.sort} />
        <input type="hidden" name="dir" value={q.dir} />
        {cities.length > 1 ? (
          <label className="space-y-1 text-sm font-medium">
            <span className="block text-ink-muted">{t2.city}</span>
            <select name="city" defaultValue={city ?? ""} className="h-10 rounded-md border border-border bg-surface px-2 text-sm">
              <option value="">{t2.allCities}</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex h-10 items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="flagged" value="1" defaultChecked={q.flagged} className="size-5 accent-navy-700" />
          {t2.flagged}
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
          {t2.show}
        </button>
        <span className="ml-auto rounded-full bg-red-50 px-3 py-1 text-sm font-semibold text-red-600 tabular-nums" data-testid="flagged-count">
          {fmt(t2.flaggedCount, { n: flaggedCount })}
        </span>
      </form>

      <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
        <table className="w-full text-sm" data-testid="quality-table">
          <thead>
            <tr className="border-b border-border">
              {header("name", t2.cols.name, "text-left")}
              <th scope="col" className="px-2 py-2 text-left font-medium text-ink-muted">
                {t2.cols.city}
              </th>
              {COLUMNS.map((c) => header(c, t2.cols[c]))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length + 2} className="px-2 py-6 text-center text-ink-muted">
                  {q.flagged ? t2.emptyFlagged : t2.empty}
                </td>
              </tr>
            ) : (
              shown.map((r) => (
                <tr key={r.id} data-testid="quality-row" data-mechanic={r.id} data-flags={r.flags.join(" ") || undefined}>
                  <th scope="row" className="px-2 py-2 text-left font-medium">
                    <Link href={`/${locale}/admin/partners/${r.id}`} className="font-semibold text-navy-700 hover:underline">
                      {r.name ?? r.phone}
                    </Link>
                    {r.inHouse ? <span className="ml-2 rounded-full bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-700">{t2.inHouse}</span> : null}
                    {isPaused(r.pausedUntil, now) ? (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800" data-testid="row-paused">
                        {t2.paused}
                      </span>
                    ) : null}
                  </th>
                  <td className="px-2 py-2 text-ink-muted">{r.city ?? t2.noCity}</td>
                  {COLUMNS.map((c) => (
                    <td key={c} className="px-2 py-2 text-right" data-metric={c}>
                      <MetricValue row={c} metrics={r.metrics} flags={r.flags} t={t2} />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {averages.length > 0 ? (
            <tfoot className="border-t-2 border-border bg-navy-50 text-ink-muted">
              {averages.map(([key, m]) => (
                <tr key={key} data-testid="quality-average" data-city={key}>
                  <th scope="row" colSpan={2} className="px-2 py-2 text-left font-semibold">
                    {fmt(t2.cityAverage, { city: key || t2.noCity })}
                  </th>
                  {COLUMNS.map((c) => (
                    <td key={c} className="px-2 py-2 text-right tabular-nums">
                      {metricText(c, m, t2)}
                    </td>
                  ))}
                </tr>
              ))}
            </tfoot>
          ) : null}
        </table>
      </div>
      <p className="text-xs text-ink-muted">{t2.complaintsLater}</p>
    </div>
  );
}
