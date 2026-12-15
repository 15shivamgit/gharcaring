import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Star } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import { getOwnRating } from "@/lib/data/reviews";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { PushSettings } from "@/components/push/push-settings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { getOwnMessageChoices } from "@/lib/data/message-choices";
import { MessageChoicesForm } from "@/components/profile/message-choices-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.profileTitle };
}

/** Partner profile basics (P1-T06 component), Notifications (P6-T02) and Ratings & reviews (P6-T07). */
export default async function PartnerProfilePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale);
  const pushKey = vapidPublicKey();
  const [rating, choices] = await Promise.all([getOwnRating(session.actor), getOwnMessageChoices(session.actor)]);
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
