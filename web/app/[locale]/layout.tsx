import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Devanagari } from "next/font/google";
import { locales } from "@/lib/i18n/config";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getSiteSettings } from "@/lib/cms/cached";
import { OfflineBanner } from "@/components/shared/offline-banner";
import { ServiceWorkerProvider } from "@/components/shared/service-worker-provider";
import { PageViewTracker } from "@/components/analytics/page-view-tracker";
import { TopLoader } from "@/components/shared/top-loader";
import "../globals.css";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

// unicode-range means the Devanagari file only downloads when Hindi text is on the page.
const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  display: "swap",
  variable: "--font-devanagari",
});

export async function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  // Default title, description and share image: Website → Site settings → SEO (AC-T10).
  const site = await getSiteSettings(locale);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  return {
    metadataBase: new URL(siteUrl),
    title: { default: site.seoTitle, template: `%s | ${t.common.appName}` },
    description: site.seoDescription,
    applicationName: t.common.appName,
    appleWebApp: { capable: true, title: t.common.appName, statusBarStyle: "default" },
    formatDetection: { telephone: false },
    alternates: {
      languages: { en: "/en", hi: "/hi", "x-default": "/en" },
    },
    openGraph: {
      type: "website",
      siteName: t.common.appName,
      locale: locale === "hi" ? "hi_IN" : "en_IN",
      ...(site.ogImageId ? { images: [`/api/files/${site.ogImageId}`] } : {}),
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#123b69",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/[locale]">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);

  return (
    <html lang={locale} className={`${inter.variable} ${devanagari.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">
        {/* The loading bar for page changes, on every screen (P6-T12). */}
        <TopLoader />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-60 focus:rounded-md focus:bg-navy-700 focus:px-4 focus:py-2 focus:text-white"
        >
          {t.common.skipToContent}
        </a>
        <OfflineBanner message={t.offline.banner} />
        <ServiceWorkerProvider>{children}</ServiceWorkerProvider>
        <PageViewTracker />
      </body>
    </html>
  );
}
