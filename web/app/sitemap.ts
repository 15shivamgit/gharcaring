import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { locales } from "@/lib/i18n/config";
import { getCatalog } from "@/lib/catalog/cached";
import { getPublishedCityPages, getPublishedPageSlugs } from "@/lib/cms/cached";
import { FIXED_PAGES } from "@/lib/cms/pages";
import { cityPagePath } from "@/lib/cms/city-pages";
import { siteUrl } from "@/lib/seo/site-url";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Made per request from the cached readers (P8-T07): prerendered at build time, the city-page
  // read stalled the build worker's MySQL connection (connect / read timeouts, every build), and
  // per request a newly published city page is listed at once.
  await connection();
  const [services, custom, cityPages] = await Promise.all([getCatalog(), getPublishedPageSlugs(), getPublishedCityPages()]);
  // Content pages (AC-T11): the fixed ones (contact included) and the published custom pages.
  const pages = [...FIXED_PAGES.map((p) => p.slug), ...custom].map((slug) => `/${slug}`);
  // City pages (P8-T07): only published ones; the others show code defaults and are noindex.
  const cities = cityPages.flatMap((p) => {
    const service = services.find((s) => s.id === p.serviceId);
    return service ? [cityPagePath(p.city, service.slug)] : [];
  });
  const paths = ["", "/services", "/faq", "/track", "/become-a-partner", ...pages, ...services.map((s) => `/services/${s.slug}`), ...cities];
  return paths.flatMap((path) =>
    locales.map((locale) => ({
      url: `${siteUrl}/${locale}${path}`,
      alternates: {
        languages: { ...Object.fromEntries(locales.map((l) => [l, `${siteUrl}/${l}${path}`])), "x-default": `${siteUrl}/en${path}` },
      },
    })),
  );
}
