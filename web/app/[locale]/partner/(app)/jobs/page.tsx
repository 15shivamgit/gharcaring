import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { listPartnerJobs, PARTNER_JOB_TABS, type PartnerJobTab } from "@/lib/data/bookings";
import { JobCard } from "@/components/partner/job-card";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.jobsTitle };
}

/**
 * My jobs (P3-T06, FR-M-08, 08-screens §1.4): Today (incl. unfinished jobs from earlier days),
 * Upcoming and Completed, each with its count. Tabs are links (`?tab=`), so they work before
 * the page's JavaScript loads.
 */
export default async function PartnerJobsPage({ searchParams }: PageProps<"/[locale]/partner/jobs">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale); // the layout checks too, but not on client-side moves between tabs
  const tab: PartnerJobTab = PARTNER_JOB_TABS.find((x) => x === query.tab) ?? "today";
  const { items, today, counts } = await listPartnerJobs(session.actor, tab);
  const j = t.partner.jobs;
  const base = `/${locale}/partner/jobs`;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.jobsTitle}</h1>

      <nav aria-label={j.tabsLabel} className="grid grid-cols-3 gap-1 rounded-(--radius-lg) bg-navy-50 p-1 md:max-w-lg">
        {PARTNER_JOB_TABS.map((key) => {
          const active = key === tab;
          return (
            <Link
              key={key}
              href={key === "today" ? base : `${base}?tab=${key}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] px-2 text-sm font-semibold",
                active ? "bg-surface text-navy-700 shadow-sm dark:bg-navy-100" : "text-ink-muted hover:text-ink",
              )}
            >
              {j.tabs[key]}
              <span className="text-xs tabular-nums" data-testid={`jobs-count-${key}`}>
                {counts[key]}
              </span>
            </Link>
          );
        })}
      </nav>

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted" data-testid="jobs-empty">
          {j.empty[tab]}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3" data-testid="jobs-list">
          {items.map((job) => (
            <li key={job.id}>
              <JobCard job={job} today={today} locale={locale} t={t} headingLevel={2} />
            </li>
          ))}
        </ul>
      )}
      {tab === "completed" && counts.completed > items.length ? (
        <p className="text-center text-sm text-ink-muted">{fmt(j.latestShown, { n: items.length })}</p>
      ) : null}
    </div>
  );
}
