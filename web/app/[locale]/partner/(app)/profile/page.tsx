import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { ProfileSettings } from "@/components/profile/profile-settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.profileTitle };
}

/** Partner profile basics (P1-T06 component). Skills, area, documents and payout come in Phase 2. */
export default async function PartnerProfilePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.profileTitle}</h1>
      <ProfileSettings profile={session.profile} locale={locale} path={`/${locale}/partner/profile`} t={t.profile} />
    </div>
  );
}
