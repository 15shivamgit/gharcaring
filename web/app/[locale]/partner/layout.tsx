import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { AppTopBar } from "@/components/layout/app-top-bar";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return {
    title: { default: t.common.partnerAppName, template: `%s | ${t.common.partnerAppName}` },
    // Separate install for mechanics: "GharCare Partner" (ADR-011).
    manifest: `/${locale}/partner/manifest.webmanifest`,
    appleWebApp: { capable: true, title: t.common.partnerAppName },
  };
}

/**
 * Partner app shell: top bar only. `(app)` adds the bottom nav for the working app; `(setup)`
 * (registration wizard, application status) has none — those screens lead somewhere else.
 */
export default async function PartnerLayout({ children }: LayoutProps<"/[locale]/partner">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <>
      <AppTopBar homeHref={`/${locale}/partner`} title={t.common.partnerAppName} locale={locale} languageLabel={t.language.label} />
      {children}
    </>
  );
}
