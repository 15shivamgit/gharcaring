import { Mulish } from "next/font/google";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { InstallPrompt } from "@/components/shared/install-prompt";
import { WhatsAppFab } from "@/components/support/whatsapp-fab";
import { MaintenanceBanner } from "@/components/layout/maintenance-banner";
import { BannerSlot } from "@/components/layout/banner-slot";
import { PreviewBar } from "@/components/layout/preview-bar";
import { Suspense } from "react";
import { AnnouncementBar } from "@/components/layout/announcement-bar";
import { PopupSlot } from "@/components/layout/popup-slot";
import { TrackingSlot } from "@/components/layout/tracking-slot";

// Headings of the public website (`font-heading`); the app and admin don't load it.
const mulish = Mulish({ subsets: ["latin"], weight: ["700", "800"], display: "swap", variable: "--font-mulish" });

export default async function MarketingLayout({ children }: LayoutProps<"/[locale]">) {
  const t = await getDictionary();
  return (
    // The website sits on the warm canvas (light mode); the wrapper carries the heading font.
    <div className={`${mulish.variable} flex flex-1 flex-col bg-canvas`}>
      <Suspense fallback={null}>
        <PreviewBar t={t.preview} />
      </Suspense>
      <MaintenanceBanner />
      <AnnouncementBar />
      <BannerSlot placement="site_top" variant="strip" />
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
      <WhatsAppFab />
      <InstallPrompt text={t.install} />
      {/* AC-T22: the visitors' popup (a watcher; the overlay loads on its trigger) and the tracking tags behind consent. */}
      <PopupSlot audience="visitors" />
      <TrackingSlot />
    </div>
  );
}
