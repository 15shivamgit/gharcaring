import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Noto_Sans_Devanagari } from "next/font/google";
import { locales } from "@/lib/i18n/config";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getSiteSettings, getTheme } from "@/lib/cms/cached";
import { OfflineBanner } from "@/components/shared/offline-banner";
import { ServiceWorkerProvider } from "@/components/shared/service-worker-provider";
import { PageViewTracker } from "@/components/analytics/page-view-tracker";
import { TopLoader } from "@/components/shared/top-loader";
import { ErrorReporter } from "@/components/shared/error-reporter";
import { COLOR_MODE_SCRIPT } from "@/lib/brand/color-mode";
import { DARK_FIXED } from "@/lib/brand/theme";
import "../globals.css";

// Body text everywhere (the website's headings add Mulish in the marketing layout).
const instrument = Instrument_Sans({ subsets: ["latin"], display: "swap", variable: "--font-instrument" });

// unicode-range means the Devanagari file only downloads when Hindi text is on the page; not
// preloaded, so English pages don't fetch its ~120 KB (P8-T06, guides/04: ≤ 2 font files).
const devanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  display: "swap",
  preload: false,
  variable: "--font-devanagari",
});

export async function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  // Default title, description and share image: Website → Site settings → SEO (AC-T10).
  const [site, theme] = await Promise.all([getSiteSettings(locale), getTheme()]);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  return {
    metadataBase: new URL(siteUrl),
    title: { default: site.seoTitle, template: `%s | ${t.common.appName}` },
    description: site.seoDescription,
    applicationName: t.common.appName,
    // The theme's app icon (AC-T20) when set, else today's; `?v=` changes with each new icon.
    icons: theme.iconFileId
      ? { icon: [{ url: `/icons/app/favicon-48.png?v=${theme.iconFileId}`, type: "image/png", sizes: "48x48" }], apple: `/icons/app/apple-180.png?v=${theme.iconFileId}` }
      : { icon: [{ url: "/icon.svg", type: "image/svg+xml" }], apple: "/icons/apple-180.png" },
    appleWebApp: { capable: true, title: t.common.appName, statusBarStyle: "default" },
    formatDetection: { telephone: false },
    openGraph: {
      type: "website",
      siteName: t.common.appName,
      locale: locale === "hi" ? "hi_IN" : "en_IN",
      ...(site.ogImageId ? { images: [`/api/files/${site.ogImageId}`] } : {}),
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  // The browser toolbar follows the colour preset (AC-T20), and the phone's dark mode.
  const { color } = await getTheme();
  return {
    themeColor: [
      { media: "(prefers-color-scheme: light)", color },
      { media: "(prefers-color-scheme: dark)", color: DARK_FIXED.bg },
    ],
    width: "device-width", initialScale: 1, viewportFit: "cover" };
}

export default async function RootLayout({ children }: LayoutProps<"/[locale]">) {
  const [t, locale, theme] = await Promise.all([getDictionary(), getLocale(), getTheme()]);

  return (
    // The colour-mode script adds `dark` to <html> before React hydrates (guides/03 §2.1).
    <html lang={locale} className={`${instrument.variable} ${devanagari.variable} antialiased`} suppressHydrationWarning>
      <head>
        {/* Light / dark before the first paint: a fixed script from code, no user data. */}
        <script id="color-mode" dangerouslySetInnerHTML={{ __html: COLOR_MODE_SCRIPT }} />
        {/* The colour preset and festive accent (AC-T20): CSS variables from code constants, server-rendered. */}
        {theme.css ? <style id="theme-colours" dangerouslySetInnerHTML={{ __html: theme.css }} /> : null}
      </head>
      <body className="flex min-h-dvh flex-col">
        {/* The loading bar for page changes, on every screen (P6-T12). */}
        <TopLoader />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-60 focus:rounded-md focus:bg-navy-700 focus:px-4 focus:py-2 focus:text-on-strong"
        >
          {t.common.skipToContent}
        </a>
        <OfflineBanner message={t.offline.banner} />
        <ServiceWorkerProvider>{children}</ServiceWorkerProvider>
        <PageViewTracker />
        <ErrorReporter />
      </body>
    </html>
  );
}
