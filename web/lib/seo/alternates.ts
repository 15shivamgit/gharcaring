import type { Metadata } from "next";
import { locales, type Locale } from "@/lib/i18n/config";

/*
 * Canonical and hreflang for public pages (P8-T07, 09 §7.3): the canonical is the page in its own
 * language; the alternates are both languages plus `x-default` → English. Paths are relative:
 * the root layout's `metadataBase` makes them absolute.
 */

/** `path` without the locale ("" for the home page, "/services/ac-repair" for others). */
export function seoAlternates(locale: Locale, path: string): NonNullable<Metadata["alternates"]> {
  const url = (l: Locale) => `/${l}${path}`;
  return {
    canonical: url(locale),
    languages: { ...Object.fromEntries(locales.map((l) => [l, url(l)])), "x-default": url("en") },
  };
}
