import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { cityScope } from "@/lib/auth/permissions";
import { canViewOps, getFunnelReport, listFunnelSources, listReportServices } from "@/lib/data/reports";
import { listActiveAreas } from "@/lib/data/areas";
import { parseReportFilters } from "@/lib/reports/filters";
import { funnelSteps } from "@/lib/reports/funnel";
import { formatDateTimeIST, todayIST } from "@/lib/utils/dates";
import { FunnelTable, GroupTable, ReportCard, ReportFilterForm, ReportTabs } from "@/components/admin/reports";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.rp.funnelTitle} · ${t.admin.title}` };
}

/**
 * Booking funnel (P8-T14, FR-D-15, 09 §6.7): visitor-days per stage from the `funnel_daily`
 * summary (cron `report-rollup`, every 15 minutes), with drop-off and breakdowns.
 */
export default async function FunnelReportPage({ searchParams }: PageProps<"/[locale]/admin/reports/funnel">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("reports.view", locale);
  const now = new Date();
  const filters = parseReportFilters(raw, now);
  const [report, services, sources, areas] = await Promise.all([
    getFunnelReport(session.actor, filters),
    listReportServices(session.actor),
    listFunnelSources(session.actor),
    listActiveAreas(),
  ]);
  const r = t.admin.rp;
  const cities = cityScope(session.actor) ?? [...new Set(areas.map((a) => a.city))].sort();
  const serviceName = new Map(services.map((s) => [s.slug, locale === "hi" ? s.nameHi : s.nameEn]));
  const steps = funnelSteps(report.totals);
  const updated =
    report.updatedAt === null ? r.neverBuilt : report.missingDays > 0 ? fmt(r.missing, { n: report.missingDays }) : fmt(r.updated, { time: formatDateTimeIST(report.updatedAt, locale) });

  return (
    <div className="space-y-6" data-testid="report-funnel">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{r.funnelTitle}</h1>
        <p className="max-w-3xl text-sm text-ink-muted">{r.funnelIntro}</p>
      </div>
      <ReportTabs locale={locale} current="funnel" showOps={canViewOps(session.actor)} r={r} />
      <ReportFilterForm
        kind="funnel"
        filters={filters}
        today={todayIST(now)}
        cities={cities}
        services={services.map((s) => ({ value: s.slug, label: serviceName.get(s.slug)! }))}
        sources={sources}
        t={t}
      />
      <p className="text-xs text-ink-muted" data-testid="funnel-updated">
        {updated}
      </p>

      {report.totals.viewed === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted" data-testid="funnel-empty">
          {r.funnelEmpty}
        </p>
      ) : (
        <>
          <ReportCard id="funnel-steps" title={r.funnelTitle} testId="funnel-steps">
            <FunnelTable steps={steps} r={r} />
          </ReportCard>
          {/* At lg the long By service list spans two rows on the left and the two short lists
              (entry source, language) stack on the right, so no card stretches into a blank. */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start 2xl:grid-cols-3">
            <ReportCard id="funnel-by-service" title={r.byService} testId="funnel-by-service" className="lg:row-span-2 2xl:row-span-1">
              <GroupTable rows={report.byService} nameOf={(k) => serviceName.get(k) ?? k} r={r} testId="funnel-services" />
            </ReportCard>
            <ReportCard id="funnel-by-source" title={r.bySource} testId="funnel-by-source">
              <GroupTable rows={report.bySource} nameOf={(k) => k || r.noSource} r={r} testId="funnel-sources" />
            </ReportCard>
            <ReportCard id="funnel-by-locale" title={r.byLocale} testId="funnel-by-locale">
              <GroupTable rows={report.byLocale} nameOf={(k) => (k === "en" || k === "hi" ? t.admin.cu.languages[k] : k || r.noSource)} r={r} testId="funnel-locales" />
            </ReportCard>
          </div>
        </>
      )}
    </div>
  );
}
