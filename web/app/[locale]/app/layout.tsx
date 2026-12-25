import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { Suspense } from "react";
import { RoleGate } from "@/components/auth/role-gate";
import { GateFallback } from "@/components/auth/gate-fallback";
import { AppTopBar } from "@/components/layout/app-top-bar";
import { BottomNav } from "@/components/layout/bottom-nav";
import { InstallPrompt } from "@/components/shared/install-prompt";
import { PushSyncGate } from "@/components/push/push-sync-gate";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import { TrackingSlot } from "@/components/layout/tracking-slot";

export default async function CustomerLayout({ children }: LayoutProps<"/[locale]/app">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const base = `/${locale}/app`;

  return (
    <>
      <MaintenanceBanner />
      <AppTopBar
        homeHref={base}
        title={t.common.appName}
        locale={locale}
        languageLabel={t.language.label}
        colorModeLabel={t.common.colorMode}
        nav={
          <BottomNav
            label={t.nav.appNav}
            items={[
              { href: base, label: t.nav.home, icon: "home", exact: true },
              { href: `${base}/bookings`, label: t.nav.bookings, icon: "bookings" },
              { href: `${base}/notifications`, label: t.nav.alerts, icon: "alerts", badge: t.alerts.unreadCount },
              { href: `${base}/profile`, label: t.nav.profile, icon: "profile", also: [`${base}/addresses`, `${base}/plans`] },
            ]}
          />
        }
      />
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 pt-4 pb-24 md:px-6 md:pt-6 md:pb-10">
        {/* Pages render only for a fully onboarded customer (lib/auth/guards.ts). */}
        <Suspense fallback={<GateFallback />}>
          <RoleGate role="customer" locale={locale}>
            {children}
          </RoleGate>
        </Suspense>
      </main>
      <InstallPrompt text={t.install} />
      {/* AC-T22: tracking tags behind the cookie banner (nothing while no id is set). */}
      <TrackingSlot />
      {/* Notifications on: re-save this phone's subscription once per visit (P6-T02). */}
      <Suspense fallback={null}>
        <PushSyncGate app="customer" />
      </Suspense>
    </>
  );
}
