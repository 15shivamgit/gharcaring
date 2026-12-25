import { Suspense } from "react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { RoleGate } from "@/components/auth/role-gate";
import { GateFallback } from "@/components/auth/gate-fallback";
import { AppTopBar } from "@/components/layout/app-top-bar";
import { InstallPrompt } from "@/components/shared/install-prompt";
import { partnerInstallText } from "@/lib/mechanics/install";

/** Registration wizard and application status (P3-T02…T04): no bottom nav, one task per screen. */
export default async function PartnerSetupLayout({ children }: { children: React.ReactNode }) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <>
      <AppTopBar homeHref={`/${locale}/partner`} title={t.common.partnerAppName} locale={locale} languageLabel={t.language.label} colorModeLabel={t.common.colorMode} partner />
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 pt-4 pb-28 md:px-6 md:pt-6">
        <Suspense fallback={<GateFallback />}>
          <RoleGate role="mechanic" locale={locale}>
            {children}
          </RoleGate>
        </Suspense>
      </main>
      <InstallPrompt text={partnerInstallText(t)} partner />
    </>
  );
}
