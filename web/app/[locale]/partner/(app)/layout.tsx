import { Suspense } from "react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { ApprovedPartnerGate } from "@/components/partner/approved-partner-gate";
import { GateFallback } from "@/components/auth/gate-fallback";
import { BottomNav } from "@/components/layout/bottom-nav";
import { AppTopBar } from "@/components/layout/app-top-bar";
import { InstallPrompt } from "@/components/shared/install-prompt";
import { partnerInstallText } from "@/lib/mechanics/install";

/** The working partner app: Home · Jobs · Earnings · Profile (approved partners, P3-T04). */
export default async function PartnerAppLayout({ children }: { children: React.ReactNode }) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const base = `/${locale}/partner`;

  return (
    <>
      <AppTopBar homeHref={base} title={t.common.partnerAppName} locale={locale} languageLabel={t.language.label} partner />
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
        {/* Approved partners only; others go to the wizard or the status screen (P3-T04). Pages check again. */}
        <Suspense fallback={<GateFallback />}>
          <ApprovedPartnerGate locale={locale}>{children}</ApprovedPartnerGate>
        </Suspense>
      </main>
      <InstallPrompt text={partnerInstallText(t)} partner />
    </>
  );
}
