import { getDictionary } from "@/lib/i18n/dictionaries";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { InstallPrompt } from "@/components/shared/install-prompt";
import { WhatsAppFab } from "@/components/support/whatsapp-fab";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import { BannerSlot } from "@/components/layout/banner-slot";
import { PreviewBar } from "@/components/layout/preview-bar";
import { Suspense } from "react";

export default async function MarketingLayout({ children }: LayoutProps<"/[locale]">) {
  const t = await getDictionary();
  return (
    <>
      <Suspense fallback={null}>
        <PreviewBar t={t.preview} />
      </Suspense>
      <MaintenanceBanner />
      <BannerSlot placement="site_top" variant="strip" />
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
      <WhatsAppFab />
      <InstallPrompt text={t.install} />
    </>
  );
}
