import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { getOwnWeeklyOff } from "@/lib/data/mechanics";
import { getSetting } from "@/lib/data/settings";
import { WEEK_ORDER, weekdayName } from "@/lib/mechanics/schedule";
import { WeeklyScheduleForm } from "@/components/partner/weekly-schedule-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.schedule.title };
}

/** Working hours (P9-T03, FR-M-16, 06 §3.1, 08 §1.4): which slots the technician works each weekday. */
export default async function PartnerSchedulePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale);
  const [off, enabled] = await Promise.all([getOwnWeeklyOff(session.actor), getSetting("slots_enabled")]);
  const s = t.partner.schedule;

  return (
    <div className="space-y-4">
      <Link href={`/${locale}/partner/profile`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.partner.reviewsBack}
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <p className="text-sm text-ink-muted">{s.intro}</p>
      </div>
      <WeeklyScheduleForm
        initialOff={off}
        days={WEEK_ORDER.map((weekday) => ({ weekday, name: weekdayName(weekday, locale) }))}
        slots={enabled.map((slot) => ({ slot, label: t.slots[slot] }))}
        t={s}
        te={t.errors}
      />
    </div>
  );
}
