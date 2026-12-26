import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { cityScope } from "@/lib/auth/permissions";
import { canViewOps, getOpsReport, listReportServices } from "@/lib/data/reports";
import { listActiveAreas } from "@/lib/data/areas";
import { parseReportFilters } from "@/lib/reports/filters";
import { formatDayIST, todayIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { BarList, Sparkline } from "@/components/admin/dashboard-charts";
import { Fact, ReportCard, ReportFilterForm, ReportTabs, minutesText } from "@/components/admin/reports";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.rp.opsTitle} · ${t.admin.title}` };
}

/**
 * Operations report (P8-T14, FR-D-15, 09 §6.7): bookings created in the range by status, channel,
 * city and service; time to assign, on-time arrival, cancellation reasons, SMS and map search
 * failures (ADR-006 trigger 1). Read live, city-scoped (`reports.view` + `booking.view`).
 */
export default async function OpsReportPage({ searchParams }: PageProps<"/[locale]/admin/reports/ops">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("reports.view", locale);
  if (!canViewOps(session.actor)) redirect(`/${locale}/admin/reports/funnel`);
  const now = new Date();
  const filters = parseReportFilters(raw, now);
  const [report, services, areas] = await Promise.all([getOpsReport(session.actor, filters), listReportServices(session.actor), listActiveAreas()]);
  const r = t.admin.rp;
  const cities = cityScope(session.actor) ?? [...new Set(areas.map((a) => a.city))].sort();
  const serviceName = (s: { nameEn: string; nameHi: string }) => (locale === "hi" ? s.nameHi : s.nameEn);
  const statusN = (key: string) => report.byStatus.find((s) => s.key === key)?.n ?? 0;
  const templates = t.admin.sms.templates as Record<string, string>;
  const empty = (text: string, testId: string) => (
    <p className="text-sm text-ink-muted" data-testid={testId}>
      {text}
    </p>
  );
  const th = "py-2 pr-3 text-left text-xs font-semibold text-ink-muted uppercase";

  return (
    <div className="space-y-6" data-testid="report-ops">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{r.opsTitle}</h1>
        <p className="max-w-3xl text-sm text-ink-muted">{r.opsIntro}</p>
      </div>
      <ReportTabs locale={locale} current="ops" showOps r={r} />
      <ReportFilterForm
        kind="ops"
        filters={filters}
        today={todayIST(now)}
        cities={cities}
        services={services.map((s) => ({ value: s.slug, label: serviceName(s) }))}
        sources={[]}
        t={t}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Fact label={r.tiles.total} value={String(report.total)} testId="ops-total" />
        <Fact label={r.tiles.completed} value={String(statusN("completed"))} testId="ops-completed" />
        <Fact label={r.tiles.cancelled} value={String(statusN("cancelled"))} testId="ops-cancelled" />
        <Fact label={r.tiles.assign} value={minutesText(report.assign.avgMinutes, r)} hint={fmt(r.tiles.assignHint, { n: report.assign.n })} testId="ops-assign" />
        <Fact
          label={r.tiles.onTime}
          value={report.onTime.percent === null ? r.none : `${report.onTime.percent}%`}
          hint={fmt(r.tiles.onTimeHint, { n: report.onTime.n })}
          testId="ops-on-time"
        />
      </div>

      <ReportCard id="ops-per-day" title={r.perDay} testId="ops-per-day">
        <Sparkline
          values={report.perDay.map((d) => d.n)}
          label={fmt(r.perDayLabel, { from: formatDayIST(filters.from, locale), to: formatDayIST(filters.to, locale), values: report.perDay.map((d) => d.n).join(", ") })}
          className="h-12 text-navy-700"
        />
      </ReportCard>

      {report.total === 0 ? (
        empty(r.noBookings, "ops-no-bookings")
      ) : (
        // Two stacks, not a 2×2 grid: a short card (Booked through has 3–4 channels) no longer
        // stretches to the height of the long one beside it. Each stack pairs a long list with a
        // short one so both columns end near the same line: status + channel | city + service.
        // On phones the cards read status, channel, city, service.
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-start">
          <div className="space-y-6">
            <ReportCard id="ops-by-status" title={r.byStatus} testId="ops-by-status">
              <BarList rows={report.byStatus.map((s) => ({ key: s.key, label: t.status[s.key], n: s.n }))} />
            </ReportCard>
            <ReportCard id="ops-by-channel" title={r.byChannel} testId="ops-by-channel">
              <BarList rows={report.bySource.map((s) => ({ key: s.key, label: t.admin.bk.sources[s.key], n: s.n }))} />
            </ReportCard>
          </div>
          <div className="space-y-6">
            <ReportCard id="ops-by-city" title={r.byCity} testId="ops-by-city">
              <BarList rows={report.byCity.map((c) => ({ key: c.key, label: c.key, n: c.n }))} />
            </ReportCard>
            <ReportCard id="ops-by-service" title={t.admin.rp.byService} testId="ops-by-service">
              <BarList rows={report.byService.map((s) => ({ key: s.slug, label: serviceName(s), n: s.n }))} />
            </ReportCard>
          </div>
        </div>
      )}

      <ReportCard id="ops-cancel" title={r.cancelTitle} testId="ops-cancel">
        {report.cancellations.total === 0 ? (
          empty(r.noCancels, "ops-no-cancels")
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={th}>
                    {r.cancelCols.by}
                  </th>
                  <th scope="col" className={th}>
                    {r.cancelCols.reason}
                  </th>
                  <th scope="col" className={cn(th, "pr-0 text-right")}>
                    {r.cancelCols.n}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.cancellations.reasons.map((c, i) => (
                  <tr key={i} className="border-b border-border last:border-0" data-row="reason">
                    <td className="py-2 pr-3 whitespace-nowrap">{c.by ? r.cancelBy[c.by] : r.none}</td>
                    <td className="py-2 pr-3">{c.reason ?? r.noReason}</td>
                    <td className="py-2 text-right font-semibold tabular-nums">{c.n}</td>
                  </tr>
                ))}
                {report.cancellations.otherN > 0 ? (
                  <tr data-row="other">
                    <td className="py-2 pr-3" colSpan={2}>
                      {r.otherReasons}
                    </td>
                    <td className="py-2 text-right font-semibold tabular-nums">{report.cancellations.otherN}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        )}
      </ReportCard>

      {/* SMS and map search each take the full width: side by side, the short SMS card left a
          blank block beside the taller weekly map table. */}
      <ReportCard id="ops-sms" title={r.smsTitle} testId="ops-sms">
        {report.sms.total === 0 ? (
          empty(r.noSms, "ops-no-sms")
        ) : (
          <>
            <p className="text-2xl font-bold tabular-nums" data-testid="ops-sms-total">
              {fmt(r.smsTotal, { n: report.sms.total })}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-ink-muted uppercase">{r.smsByStatus}</h3>
                <BarList rows={report.sms.byStatus.map((s) => ({ key: s.key, label: r.smsStatus[s.key], n: s.n }))} />
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-ink-muted uppercase">{r.smsByTemplate}</h3>
                <BarList rows={report.sms.byTemplate.map((s) => ({ key: s.key, label: templates[s.key] ?? s.key, n: s.n }))} />
              </div>
            </div>
          </>
        )}
      </ReportCard>

      <ReportCard id="ops-maps" title={r.mapsTitle} testId="ops-maps">
        <p className="text-xs text-ink-muted">{r.mapsIntro}</p>
        {report.maps.length === 0 ? (
          empty(r.noMaps, "ops-no-maps")
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-md text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={th}>
                    {r.mapsCols.week}
                  </th>
                  <th scope="col" className={th}>
                    {r.mapsCols.city}
                  </th>
                  <th scope="col" className={cn(th, "text-right")}>
                    {r.mapsCols.searched}
                  </th>
                  <th scope="col" className={cn(th, "text-right")}>
                    {r.mapsCols.notFound}
                  </th>
                  <th scope="col" className={cn(th, "text-right")}>
                    {r.mapsCols.noResults}
                  </th>
                  <th scope="col" className={cn(th, "pr-0 text-right")}>
                    {r.mapsCols.errors}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.maps.map((w) => (
                  <tr key={`${w.week}|${w.city}`} className={cn("border-b border-border last:border-0", w.red && "bg-red-50 text-red-600")} data-row="maps" data-red={w.red ? "1" : "0"}>
                    <td className="py-2 pr-3 whitespace-nowrap">{formatDayIST(w.week, locale)}</td>
                    <td className="py-2 pr-3">
                      {w.city || r.none}
                      {w.red ? <span className="ml-2 text-xs font-semibold">· {r.mapsRed}</span> : null}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{w.searched}</td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">
                      {w.notFound}
                      {w.notFoundPercent === null ? "" : ` (${w.notFoundPercent}%)`}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{w.noResults}</td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">
                      {w.errors}
                      {w.errorPercent === null ? "" : ` (${w.errorPercent}%)`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ReportCard>
      <p className="text-xs text-ink-muted">{r.blockNote}</p>
    </div>
  );
}
