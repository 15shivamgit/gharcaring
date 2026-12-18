import { CITIES } from "@/lib/catalog/cities";
import type { Locale } from "@/lib/i18n/config";

/*
 * City × service landing pages (P8-T07 + AC-T14, 09 §7.3 "How P8-T07 + AC-T14 build it"): limits,
 * the publish check and how a page's texts fall back to the code defaults. No zod here: the admin
 * editor (a client component) reads the limits.
 */

export const CITY_INTRO_MIN = 80;
export const CITY_INTRO_MAX = 1000;
export const CITY_AREAS_MAX = 20;
export const CITY_AREA_MAX = 60;
export const SEO_TITLE_MAX = 60;
export const SEO_DESCRIPTION_MAX = 160;

export type CityKey = (typeof CITIES)[number]["key"];
export type CityPageAreas = { en: string[]; hi: string[] };
export type CityPageSeo = { titleEn: string; titleHi: string; descriptionEn: string; descriptionHi: string };
export type CityPageContent = { introEn: string; introHi: string; areas: CityPageAreas; seo: CityPageSeo };

export const EMPTY_SEO: CityPageSeo = { titleEn: "", titleHi: "", descriptionEn: "", descriptionHi: "" };
export const EMPTY_AREAS: CityPageAreas = { en: [], hi: [] };

export function isCityKey(value: unknown): value is CityKey {
  return typeof value === "string" && CITIES.some((c) => c.key === value);
}

export function cityOf(key: string): (typeof CITIES)[number] | null {
  return CITIES.find((c) => c.key === key) ?? null;
}

/** Comparison form of an intro for the "unique intros" rule: trimmed, spaces folded, lower case. */
export function introKey(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * What keeps a city page from being published: `introEn` / `introHi` (missing, or outside
 * 80–1000 characters), `introEn:duplicate` / `introHi:duplicate` (the same as another published
 * page's), `seoTitle` / `seoDescription` (filled in one language only).
 */
export function cityPageProblems(content: CityPageContent, others: { introEn: string; introHi: string }[]): string[] {
  const problems: string[] = [];
  for (const [field, text] of [
    ["introEn", content.introEn],
    ["introHi", content.introHi],
  ] as const) {
    const length = text.trim().length;
    if (length < CITY_INTRO_MIN || length > CITY_INTRO_MAX) problems.push(field);
    else if (others.some((o) => introKey(o[field]) === introKey(text))) problems.push(`${field}:duplicate`);
  }
  const oneSided = (a: string, b: string) => (a.trim() === "") !== (b.trim() === "");
  if (oneSided(content.seo.titleEn, content.seo.titleHi)) problems.push("seoTitle");
  if (oneSided(content.seo.descriptionEn, content.seo.descriptionHi)) problems.push("seoDescription");
  return problems;
}

/** The page's list of areas in one language (Hindi falls back to the English list when empty). */
export function areasFor(areas: CityPageAreas, locale: Locale): string[] {
  return locale === "hi" && areas.hi.length > 0 ? areas.hi : areas.en;
}

/** Lines of a textarea → a clean list: trimmed, empty and repeated lines left out. */
export function areaLines(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const name = line.trim().replace(/\s+/g, " ");
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/** A text in the page's language: Hindi falls back to English; "" = use the code default. */
export function pick(en: string, hi: string, locale: Locale): string {
  return (locale === "hi" ? hi.trim() || en.trim() : en.trim()) || "";
}

/** The path of a city page without the locale: `/begusarai/ac-repair`. */
export const cityPagePath = (city: string, service: string) => `/${city}/${service}`;

export type CityCellState = "published" | "draft" | "empty";

/** A cell of the admin grid: published, a saved draft, or no row yet. */
export function cityCellState(row: { isPublished: boolean } | undefined): CityCellState {
  if (!row) return "empty";
  return row.isPublished ? "published" : "draft";
}
