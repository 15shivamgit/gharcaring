import type { Metadata } from "next";
import { CalendarCheck, Gift, MapPin } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { ProfileSettings, type ProfileRow } from "@/components/profile/profile-settings";
import { HelpSheet } from "@/components/support/help-sheet";
import { helpSheetProps } from "@/lib/support/help-props";
import { PushSettings } from "@/components/push/push-settings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { getOwnMessageChoices } from "@/lib/data/message-choices";
import { getSetting } from "@/lib/data/settings";
import { listOwnAddresses } from "@/lib/data/addresses";
import { listOwnPlans } from "@/lib/data/plans";
import { getActivePlans } from "@/lib/plans/cached";
import { MessageChoicesForm } from "@/components/profile/message-choices-form";
import { BlockedSection } from "@/components/chat/blocked-section";
import { listOwnChatBlocks } from "@/lib/data/chat-blocks";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.profile.title };
}

/** Customer profile (P1-T06, 08 §1.3). Rendered inside the layout's RoleGate + Suspense. */
export default async function ProfilePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const help = await helpSheetProps(locale);
  const pushKey = vapidPublicKey();
  const [choices, referrals, onSale, mine, addresses, blocks] = await Promise.all([
    getOwnMessageChoices(session.actor),
    getSetting("referral_enabled"),
    getActivePlans(),
    listOwnPlans(session.actor),
    listOwnAddresses(session.actor),
    listOwnChatBlocks(session.actor),
  ]);
  const accountLinks: ProfileRow[] = [
    {
      href: `/${locale}/app/addresses`,
      label: t.addresses.profileLink,
      hint: addresses.length > 0 ? fmt(t.addresses.profileHintSome, { count: addresses.length }) : t.addresses.profileHintNone,
      icon: <MapPin />,
    },
    ...(onSale.length > 0 || mine.length > 0 ? [{ href: `/${locale}/app/plans`, label: t.plans.profileLink, hint: t.plans.profileHint, icon: <CalendarCheck /> }] : []),
    ...(referrals ? [{ href: `/${locale}/app/refer`, label: t.refer.profileLink, hint: t.refer.profileHint, icon: <Gift /> }] : []),
  ];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.profile.title}</h1>
      <ProfileSettings
        profile={session.profile}
        locale={locale}
        path={`/${locale}/app/profile`}
        t={t.profile}
        accountLinks={accountLinks}
        blockedPeople={<BlockedSection blocks={blocks} audience="customer" locale={locale} t={t} />}
        help={<HelpSheet {...help} rowHint={t.help.profileBody} />}
        deleteLink={{ href: `/${locale}/app/profile/delete`, label: t.account.deleteLink }}
        messageChoices={<MessageChoicesForm partner={false} initial={choices} t={t.choices} />}
        notificationsSide="left"
        notifications={
          pushKey ? <PushSettings publicKey={pushKey} app="customer" userId={session.actor.userId} appName={t.common.appName} t={t.push} /> : null
        }
      />
    </div>
  );
}
