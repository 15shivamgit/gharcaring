import type { Locale } from "@/lib/i18n/config";

/*
 * CMS content keeps both languages side by side: `titleEn` / `titleHi`. Public pages get one
 * language under the plain key (`title`), Hindi falling back to English when it is empty
 * (09 §7.3). Works through nested objects and lists.
 */

const PAIR = /^(.+)(En|Hi)$/;

const blank = (value: unknown) => value === undefined || value === null || (typeof value === "string" && value.trim() === "");

export function localize(value: unknown, locale: Locale): unknown {
  if (Array.isArray(value)) return value.map((item) => localize(item, locale));
  if (typeof value !== "object" || value === null) return value;
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const pairs = new Set<string>();
  for (const [key, item] of Object.entries(source)) {
    const match = PAIR.exec(key);
    if (match) pairs.add(match[1]!);
    else out[key] = localize(item, locale);
  }
  // A language pair wins over a plain key of the same name.
  for (const base of pairs) {
    const en = source[`${base}En`];
    const hi = source[`${base}Hi`];
    out[base] = localize(locale === "hi" && !blank(hi) ? hi : (en ?? hi), locale);
  }
  return out;
}
