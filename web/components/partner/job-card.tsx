import Link from "next/link";
import { ChevronRight, MapPin } from "lucide-react";
import type { PartnerJob } from "@/lib/data/bookings";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { jobDay } from "@/lib/partner/job-day";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";
import { StatusChip } from "@/components/shared/status-chip";

/**
 * One job in the partner app (P3-T06): service, day + slot, area, status, and the amount once
 * completed. The whole card opens the job detail (P3-T08).
 */
export function JobCard({ job, today, locale, t, headingLevel = 3 }: { job: PartnerJob; today: string; locale: Locale; t: Messages; headingLevel?: 2 | 3 }) {
  // h3 under a section heading (partner home); h2 straight under the page title (Jobs list, P8-T11).
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const name = locale === "hi" ? job.category.nameHi : job.category.nameEn;
  const j = t.partner.jobs;
  return (
    <Link
      href={`/${locale}/partner/jobs/${job.id}`}
      data-testid="job-card"
      className="flex items-start gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 transition-colors hover:border-navy-100 hover:bg-navy-50"
    >
      <ServiceIcon icon={job.category.icon} className="size-11 shrink-0" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
          <Heading className="min-w-0 truncate font-semibold">{name}</Heading>
          <StatusChip status={job.status} label={t.status[job.status]} />
        </div>
        <p className="text-sm font-medium">
          {jobDay(job.scheduledDate, today, locale, j)} · {t.slots[job.timeSlot]}
        </p>
        <p className="flex items-center gap-1 text-sm text-ink-muted">
          <MapPin aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{[job.addressSnapshot.area, job.addressSnapshot.city].filter(Boolean).join(", ")}</span>
        </p>
        <p className="flex items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="tabular-nums">{job.code}</span>
          {job.status === "completed" ? (
            <span className="text-sm font-semibold text-green-700 tabular-nums">{fmt(j.collected, { amount: formatINR(job.totalDuePaise, locale) })}</span>
          ) : null}
        </p>
      </div>
      <ChevronRight aria-hidden="true" className="mt-3 size-5 shrink-0 text-ink-subtle" />
    </Link>
  );
}
