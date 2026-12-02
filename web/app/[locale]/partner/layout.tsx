import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { Suspense } from "react";
import { RoleGate } from "@/components/auth/role-gate";
import { GateFallback } from "@/components/auth/gate-fallback";
import { AppTopBar } from "@/components/layout/app-top-bar";
import { BottomNav } from "@/components/layout/bottom-nav";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return {
    title: { default: t.common.partnerAppName, template: `%s | ${t.common.partnerAppName}` },
    // Separate install for mechanics: "GharCare Partner" (ADR-011).
    manifest: `/${locale}/partner/manifest.webmanifest`,
    appleWebApp: { capable: true, title: t.common.partnerAppName },
  };
}

export default async function PartnerLayout({ children }: LayoutProps<"/[locale]/partner">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const base = `/${locale}/partner`;

  return (
    <>
      <AppTopBar
        homeHref={base}
        title={t.common.partnerAppName}
        locale={locale}
        languageLabel={t.language.label}
      />
      <div className="mx-auto w-full max-w-xl md:max-w-3xl md:px-4 md:pt-4">
        <BottomNav
          label={t.nav.appNav}
          items={[
            { href: base, label: t.nav.home, icon: "home", exact: true },
            { href: `${base}/jobs`, label: t.nav.jobs, icon: "jobs" },
            { href: `${base}/earnings`, label: t.nav.earnings, icon: "earnings" },
            { href: `${base}/profile`, label: t.nav.profile, icon: "profile" },
          ]}
        />
      </div>
      <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 pt-4 pb-24 md:max-w-3xl md:pb-10">
        {/* Pages render only for a fully onboarded mechanic (lib/auth/guards.ts). */}
        <Suspense fallback={<GateFallback />}>
          <RoleGate role="mechanic" locale={locale}>
            {children}
          </RoleGate>
        </Suspense>
      </main>
    </>
  );
}
