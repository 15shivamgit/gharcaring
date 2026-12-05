import type { MetadataRoute } from "next";
import { loadMessages } from "@/lib/i18n/messages";
import { isLocale, locales } from "@/lib/i18n/config";

export async function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

/**
 * Manifest for the separate "GharCare Partner" install (ADR-011, amended in P3-T12). One app for
 * both languages: same `id`, and `start_url` `/partner` goes to the saved language (proxy.ts), so
 * the app opens in the language the mechanic chose. Scope `/`: a per-language scope sent the
 * language switch outside the app. Only the name and description follow the URL's language.
 */
export async function GET(_req: Request, { params }: RouteContext<"/[locale]/partner/manifest.webmanifest">) {
  const { locale } = await params;
  const lang = isLocale(locale) ? locale : "en";
  const t = await loadMessages(lang);

  const manifest: MetadataRoute.Manifest = {
    id: "/partner",
    name: t.common.partnerAppName,
    short_name: "GC Partner",
    description: t.home.partnerBody,
    start_url: "/partner",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f5f7fa",
    theme_color: "#0b2b50",
    lang,
    icons: [
      { src: "/icons/partner-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/partner-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/partner-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };

  return Response.json(manifest, {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
  });
}
