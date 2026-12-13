import type { MetadataRoute } from "next";
import { locales } from "@/lib/i18n/config";
import { getCatalog } from "@/lib/catalog/cached";
import { getPublishedPageSlugs } from "@/lib/cms/cached";
import { FIXED_PAGES } from "@/lib/cms/pages";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [services, custom] = await Promise.all([getCatalog(), getPublishedPageSlugs()]);
  // Content pages (AC-T11): the fixed ones (contact included) and the published custom pages.
  const pages = [...FIXED_PAGES.map((p) => p.slug), ...custom].map((slug) => `/${slug}`);
  const paths = ["", "/faq", "/track", "/become-a-partner", ...pages, ...services.map((s) => `/services/${s.slug}`)];
  return paths.flatMap((path) =>
    locales.map((locale) => ({
      url: `${siteUrl}/${locale}${path}`,
      alternates: {
        languages: Object.fromEntries(locales.map((l) => [l, `${siteUrl}/${l}${path}`])),
      },
    })),
  );
}
