import type { MetadataRoute } from "next";
import { locales } from "@/lib/i18n/config";
import { getCatalog } from "@/lib/catalog/cached";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const services = await getCatalog();
  const paths = ["", "/faq", "/track", "/contact", "/become-a-partner", ...services.map((s) => `/services/${s.slug}`)];
  return paths.flatMap((path) =>
    locales.map((locale) => ({
      url: `${siteUrl}/${locale}${path}`,
      alternates: {
        languages: Object.fromEntries(locales.map((l) => [l, `${siteUrl}/${l}${path}`])),
      },
    })),
  );
}
