import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { ProfileSettings } from "@/components/profile/profile-settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.profile.title };
}

/** Customer profile (P1-T06). Rendered inside the layout's RoleGate + Suspense. */
export default async function ProfilePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.profile.title}</h1>
      <ProfileSettings
        profile={session.profile}
        locale={locale}
        path={`/${locale}/app/profile`}
        t={t.profile}
        addressesLink={{ href: `/${locale}/app/addresses`, label: t.addresses.profileLink }}
      />
    </div>
  );
}
