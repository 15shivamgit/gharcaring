import type { Locale } from "@/lib/i18n/config";
import { pick, type CityPageSeo } from "./city-pages";

/*
 * Service-page SEO (P8-T07 + AC-T14, 09 §7.3): the `seo` block of page `service:<slug>` keeps the
 * search title, description and share image. Empty texts = the service's own name and description.
 */

export const SERVICE_SEO_BLOCK = "seo";

/** The block's page key: `service:ac-repair`. */
export const servicePage = (slug: string) => `service:${slug}`;

export type ServiceSeo = CityPageSeo & { imageId: string };

export const EMPTY_SERVICE_SEO: ServiceSeo = { titleEn: "", titleHi: "", descriptionEn: "", descriptionHi: "", imageId: "" };

/** Pairs filled in one language only: `title`, `description`. */
export function serviceSeoProblems(seo: ServiceSeo): string[] {
  const oneSided = (a: string, b: string) => (a.trim() === "") !== (b.trim() === "");
  const problems: string[] = [];
  if (oneSided(seo.titleEn, seo.titleHi)) problems.push("title");
  if (oneSided(seo.descriptionEn, seo.descriptionHi)) problems.push("description");
  return problems;
}

/** A stored block's data as a full SEO record (missing or odd fields → empty). */
export function serviceSeoOf(data: Record<string, unknown> | null | undefined): ServiceSeo {
  const text = (key: keyof ServiceSeo) => (typeof data?.[key] === "string" ? (data[key] as string) : "");
  return { titleEn: text("titleEn"), titleHi: text("titleHi"), descriptionEn: text("descriptionEn"), descriptionHi: text("descriptionHi"), imageId: text("imageId") };
}

/** The page's title and description in one language ("" = use the default). */
export function seoTexts(seo: CityPageSeo, locale: Locale): { title: string; description: string } {
  return { title: pick(seo.titleEn, seo.titleHi, locale), description: pick(seo.descriptionEn, seo.descriptionHi, locale) };
}
