import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { getPartnerHome } from "@/lib/data/bookings";
import { getOwnQualityNotice } from "@/lib/data/mechanic-performance";
import { QualityNotice } from "@/components/partner/quality-notice";
import { formatINR } from "@/lib/utils/money";
import { OnlineToggle } from "@/components/partner/online-toggle";
import { JobCard } from "@/components/partner/job-card";
import { PushCard } from "@/components/push/push-card";
import { vapidPublicKey } from "@/lib/push/vapid";
import { bannerCityFor } from "@/lib/data/banners";
import { BannerSlot } from "@/components/layout/banner-slot";

/**
 * Partner home (P3-T06, FR-M-06, 08-screens §1.4): the Online/Offline switch, today's numbers
 * and the next job. Incoming offers arrive with dispatch (Phase 4). A warning from staff and a
 * pause from new offers show at the top (AC-T06).
 */
export default async function PartnerHomePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale); // session first: keeps the build away from the DB
  const [{ isOnline, today, summary, nextJob }, quality, city] = await Promise.all([getPartnerHome(session.actor), getOwnQualityNotice(session.actor), bannerCityFor(session.actor)]);
  const h = t.partner.home;
  const firstName = session.profile.fullName?.split(" ")[0];
  const pushKey = vapidPublicKey();

  const tiles = [
    { label: h.jobsToday, value: String(summary.jobsToday), testId: "today-jobs" },
    { label: h.doneToday, value: String(summary.doneToday), testId: "today-done" },
    { label: h.collectedToday, value: formatINR(summary.collectedTodayPaise, locale), testId: "today-collected" },
  ];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">{t.partner.homeTitle}</h1>
        {firstName ? <p className="text-ink-muted">{fmt(h.greeting, { name: firstName })}</p> : null}
      </header>

      <BannerSlot placement="partner_home" city={city} />

      <QualityNotice warning={quality.warning} pausedUntil={quality.pausedUntil} locale={locale} t={h.quality} te={t.errors} />

      {/* Wide screens: the switch and today's numbers on the left, the next job on the right. */}
      <div className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <div className="space-y-6">
          <OnlineToggle initial={isOnline} t={h} te={t.errors} />

          <section aria-labelledby="today-title" className="space-y-2">
            <h2 id="today-title" className="text-lg font-bold">
              {h.todayTitle}
            </h2>
            <dl className="grid grid-cols-3 gap-3">
              {tiles.map((tile) => (
                <div key={tile.testId} className="rounded-(--radius-lg) border border-border bg-surface p-3">
                  <dt className="text-sm text-ink-muted">{tile.label}</dt>
                  <dd className="text-xl font-bold tabular-nums" data-testid={tile.testId}>
                    {tile.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <div className="space-y-6">
          <section aria-labelledby="next-job-title" className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="next-job-title" className="text-lg font-bold">
                {nextJob && nextJob.status !== "assigned" ? h.currentJobTitle : h.nextJobTitle}
              </h2>
              <Link href={`/${locale}/partner/jobs`} className="inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-navy-700 hover:underline">
                {h.allJobs}
                <ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
            {nextJob ? (
              <div data-testid="next-job">
                <JobCard job={nextJob} today={today} locale={locale} t={t} />
              </div>
            ) : (
              <div className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-5 text-center" data-testid="no-next-job">
                <p className="font-semibold">{h.noNextJob}</p>
                <p className="text-sm text-ink-muted">{h.noNextJobHint}</p>
              </div>
            )}
          </section>

          {/* New jobs and job changes even with the app closed (P6-T02). Last: it shows only after the
              browser checks, so nothing above it moves (CLS, P8-T06). */}
          {pushKey ? <PushCard publicKey={pushKey} app="partner" userId={session.actor.userId} appName={t.common.partnerAppName} t={t.push} /> : null}
        </div>
      </div>
    </div>
  );
}
