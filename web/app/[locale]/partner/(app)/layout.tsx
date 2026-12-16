import { Suspense } from "react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { ApprovedPartnerGate } from "@/components/partner/approved-partner-gate";
import { GateFallback } from "@/components/auth/gate-fallback";
import { PartnerNav } from "@/components/partner/partner-nav";
import { PartnerLocation } from "@/components/partner/partner-location";
import { PartnerOffers } from "@/components/partner/partner-offers";
import { AppTopBar } from "@/components/layout/app-top-bar";
import { InstallPrompt } from "@/components/shared/install-prompt";
import { partnerInstallText } from "@/lib/mechanics/install";
import { PushSyncGate } from "@/components/push/push-sync-gate";

/**
 * The working partner app: Home · Jobs · Alerts · Earnings · Profile (approved partners, P3-T04;
 * no Earnings for in-house technicians, P3-T15). While online it sends the last-known location (P4-T06)
 * and shows incoming job offers (P4-T08).
 */
export default async function PartnerAppLayout({ children }: { children: React.ReactNode }) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const base = `/${locale}/partner`;

  return (
    <>
      <AppTopBar homeHref={base} title={t.common.partnerAppName} locale={locale} languageLabel={t.language.label} colorModeLabel={t.common.colorMode} partner />
      <div className="mx-auto w-full max-w-xl md:max-w-3xl md:px-4 md:pt-4">
        <PartnerNav base={base} t={t.nav} unreadCount={t.alerts.unreadCount} />
      </div>
      {/* While online: last-known location every minute, and a note if location is blocked (P4-T06). */}
      <PartnerLocation t={t.partner.location} />
      {/* While online: incoming job offers, over every partner screen (P4-T08). */}
      <PartnerOffers locale={locale} t={t} />
      <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 pt-4 pb-24 md:max-w-3xl md:pb-10">
        {/* Approved partners only; others go to the wizard or the status screen (P3-T04). Pages check again. */}
        <Suspense fallback={<GateFallback />}>
          <ApprovedPartnerGate locale={locale}>{children}</ApprovedPartnerGate>
        </Suspense>
      </main>
      <InstallPrompt text={partnerInstallText(t)} partner />
      {/* Notifications on: re-save this phone's subscription once per visit (P6-T02). */}
      <Suspense fallback={null}>
        <PushSyncGate app="partner" />
      </Suspense>
    </>
  );
}
