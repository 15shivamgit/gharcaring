import type { Metadata } from "next";
import { CalendarClock, Star } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import { getOwnRating } from "@/lib/data/reviews";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { PushSettings } from "@/components/push/push-settings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { getOwnMessageChoices } from "@/lib/data/message-choices";
import { MessageChoicesForm } from "@/components/profile/message-choices-form";
import { BlockedSection } from "@/components/chat/blocked-section";
import { listOwnChatBlocks } from "@/lib/data/chat-blocks";
import { getOwnWeeklyOff } from "@/lib/data/mechanics";
import { getSetting } from "@/lib/data/settings";
import { workingSlotCount } from "@/lib/mechanics/schedule";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.profileTitle };
}

/** Partner profile basics (P1-T06 component), Notifications (P6-T02), and under "Your account" Ratings & reviews (P6-T07) and Working hours (P9-T03). */
export default async function PartnerProfilePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale);
  const pushKey = vapidPublicKey();
  const [rating, choices, off, enabled, blocks] = await Promise.all([
    getOwnRating(session.actor),
    getOwnMessageChoices(session.actor),
    getOwnWeeklyOff(session.actor),
    getSetting("slots_enabled"),
    listOwnChatBlocks(session.actor),
  ]);
  const offCount = 7 * enabled.length - workingSlotCount(new Set(off), enabled);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.profileTitle}</h1>
      <ProfileSettings
        profile={session.profile}
        locale={locale}
        path={`/${locale}/partner/profile`}
        t={t.profile}
        accountLinks={[
          {
            href: `/${locale}/partner/profile/reviews`,
            label: t.partner.reviewsLink,
            hint: rating.ratingCount > 0 ? fmt(t.partner.reviewsSummary, { avg: rating.ratingAvg.toFixed(1), count: rating.ratingCount }) : t.partner.reviewsNone,
            icon: <Star className="fill-orange-500 text-orange-500" />,
            testId: "reviews-link",
          },
          {
            href: `/${locale}/partner/profile/schedule`,
            label: t.partner.schedule.title,
            hint: offCount > 0 ? fmt(t.partner.schedule.someOff, { count: offCount }) : t.partner.schedule.allOn,
            icon: <CalendarClock />,
            testId: "schedule-link",
          },
        ]}
        blockedPeople={<BlockedSection blocks={blocks} audience="technician" locale={locale} t={t} />}
        deleteLink={{ href: `/${locale}/partner/delete-account`, label: t.account.deleteLink }}
        messageChoices={<MessageChoicesForm partner initial={choices} t={t.choices} />}
        notifications={
          pushKey ? <PushSettings publicKey={pushKey} app="partner" userId={session.actor.userId} appName={t.common.partnerAppName} t={t.push} /> : null
        }
      />
    </div>
  );
}
