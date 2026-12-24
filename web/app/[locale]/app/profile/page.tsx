import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { LifeBuoy } from "lucide-react";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { HelpSheet } from "@/components/support/help-sheet";
import { helpSheetProps } from "@/lib/support/help-props";
import { PushSettings } from "@/components/push/push-settings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { getOwnMessageChoices } from "@/lib/data/message-choices";
import { getSetting } from "@/lib/data/settings";
import { listOwnPlans } from "@/lib/data/plans";
import { getActivePlans } from "@/lib/plans/cached";
import { MessageChoicesForm } from "@/components/profile/message-choices-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.profile.title };
}

/** Customer profile (P1-T06). Rendered inside the layout's RoleGate + Suspense. */
export default async function ProfilePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const help = await helpSheetProps(locale);
  const pushKey = vapidPublicKey();
  const [choices, referrals, onSale, mine] = await Promise.all([
    getOwnMessageChoices(session.actor),
    getSetting("referral_enabled"),
    getActivePlans(),
    listOwnPlans(session.actor),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.profile.title}</h1>
      <ProfileSettings
        profile={session.profile}
        locale={locale}
        path={`/${locale}/app/profile`}
        t={t.profile}
        referLink={referrals ? { href: `/${locale}/app/refer`, label: t.refer.profileLink } : null}
        plansLink={onSale.length > 0 || mine.length > 0 ? { href: `/${locale}/app/plans`, label: t.plans.profileLink } : null}
        addressesLink={{ href: `/${locale}/app/addresses`, label: t.addresses.profileLink }}
        deleteLink={{ href: `/${locale}/app/profile/delete`, label: t.account.deleteLink }}
        messageChoices={<MessageChoicesForm partner={false} initial={choices} t={t.choices} />}
        notifications={
          pushKey ? <PushSettings publicKey={pushKey} app="customer" userId={session.actor.userId} appName={t.common.appName} t={t.push} /> : null
        }
      />
      <section aria-labelledby="profile-help" className="flex items-start gap-3 rounded-(--radius-lg) bg-navy-50 p-4">
        <LifeBuoy aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
        <div className="space-y-1">
          <h2 id="profile-help" className="font-semibold">
            {t.help.profileTitle}
          </h2>
          <p className="text-sm text-ink-muted">{t.help.profileBody}</p>
          <HelpSheet {...help} className="mt-1" />
        </div>
      </section>
    </div>
  );
}
