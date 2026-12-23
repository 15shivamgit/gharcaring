import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, ChevronRight, Star } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import { getOwnRating } from "@/lib/data/reviews";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { PushSettings } from "@/components/push/push-settings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { getOwnMessageChoices } from "@/lib/data/message-choices";
import { MessageChoicesForm } from "@/components/profile/message-choices-form";
import { getOwnWeeklyOff } from "@/lib/data/mechanics";
import { getSetting } from "@/lib/data/settings";
import { workingSlotCount } from "@/lib/mechanics/schedule";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.profileTitle };
}

/** Partner profile basics (P1-T06 component), Notifications (P6-T02), Ratings & reviews (P6-T07) and Working hours (P9-T03). */
export default async function PartnerProfilePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale);
  const pushKey = vapidPublicKey();
  const [rating, choices, off, enabled] = await Promise.all([
    getOwnRating(session.actor),
    getOwnMessageChoices(session.actor),
    getOwnWeeklyOff(session.actor),
    getSetting("slots_enabled"),
  ]);
  const offCount = 7 * enabled.length - workingSlotCount(new Set(off), enabled);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.profileTitle}</h1>
      <Link
        href={`/${locale}/partner/profile/reviews`}
        className="flex items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 hover:bg-navy-50"
        data-testid="reviews-link"
      >
        <Star aria-hidden="true" className="size-5 shrink-0 fill-orange-500 text-orange-500" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t.partner.reviewsLink}</span>
          <span className="block text-sm text-ink-muted">
            {rating.ratingCount > 0 ? fmt(t.partner.reviewsSummary, { avg: rating.ratingAvg.toFixed(1), count: rating.ratingCount }) : t.partner.reviewsNone}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
      </Link>
      <Link
        href={`/${locale}/partner/profile/schedule`}
        className="flex items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 hover:bg-navy-50"
        data-testid="schedule-link"
      >
        <CalendarClock aria-hidden="true" className="size-5 shrink-0 text-navy-700" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t.partner.schedule.title}</span>
          <span className="block text-sm text-ink-muted">{offCount > 0 ? fmt(t.partner.schedule.someOff, { count: offCount }) : t.partner.schedule.allOn}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
      </Link>
      <ProfileSettings
        profile={session.profile}
        locale={locale}
        path={`/${locale}/partner/profile`}
        t={t.profile}
        deleteLink={{ href: `/${locale}/partner/delete-account`, label: t.account.deleteLink }}
        messageChoices={<MessageChoicesForm partner initial={choices} t={t.choices} />}
        notifications={
          pushKey ? <PushSettings publicKey={pushKey} app="partner" userId={session.actor.userId} appName={t.common.partnerAppName} t={t.push} /> : null
        }
      />
    </div>
  );
}
