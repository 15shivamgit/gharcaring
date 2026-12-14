import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return {
    title: { default: t.common.partnerAppName, template: `%s | ${t.common.partnerAppName}` },
    // Separate install for mechanics: "GharCare Partner", its own icons (ADR-011, P3-T12).
    manifest: `/${locale}/partner/manifest.webmanifest`,
    // Its own favicon line too: this replaces the root layout's `icons`.
    icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }], apple: "/icons/partner-apple-180.png" },
    appleWebApp: { capable: true, title: t.common.partnerAppName },
  };
}

/**
 * Partner app: metadata only. The top bar and install prompt come from `(app)` (the working app,
 * with the bottom nav) and `(setup)` (registration wizard, application status), so the
 * first-launch language picker (`/partner/language`, P3-T12) can be full screen.
 */
export default function PartnerLayout({ children }: LayoutProps<"/[locale]/partner">) {
  return <>{children}</>;
}
