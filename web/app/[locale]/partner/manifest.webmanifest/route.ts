import type { MetadataRoute } from "next";
import { loadMessages } from "@/lib/i18n/messages";
import { isLocale, locales } from "@/lib/i18n/config";

export async function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

/** Manifest for the separate "GharCare Partner" install (ADR-011). */
export async function GET(_req: Request, { params }: RouteContext<"/[locale]/partner/manifest.webmanifest">) {
  const { locale } = await params;
  const lang = isLocale(locale) ? locale : "en";
  const t = await loadMessages(lang);

  const manifest: MetadataRoute.Manifest = {
    id: `/${lang}/partner`,
    name: t.common.partnerAppName,
    short_name: "GC Partner",
    description: t.home.partnerBody,
    start_url: `/${lang}/partner`,
    scope: `/${lang}/partner`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#f5f7fa",
    theme_color: "#0b2b50",
    lang,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };

  return Response.json(manifest, {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
  });
}
