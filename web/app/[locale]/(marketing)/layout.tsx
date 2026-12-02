import { getDictionary } from "@/lib/i18n/dictionaries";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { InstallPrompt } from "@/components/shared/install-prompt";

export default async function MarketingLayout({ children }: LayoutProps<"/[locale]">) {
  const t = await getDictionary();
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
      <InstallPrompt text={t.install} />
    </>
  );
}
