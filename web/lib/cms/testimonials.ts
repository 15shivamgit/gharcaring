import { CITIES } from "@/lib/catalog/cities";
import type { Locale } from "@/lib/i18n/config";

/*
 * Testimonials (AC-T12, 09 §7.3 "How AC-T12 builds it"): only consented entries are published,
 * and there are no built-in ones (09 §1 principle 6: nothing made up).
 */

export const TESTIMONIAL_NAME_MAX = 60;
export const TESTIMONIAL_TEXT_MAX = 400;
/** At most this many on the home page. */
export const HOME_TESTIMONIAL_LIMIT = 6;
/** A review can be linked from this many stars up. */
export const REVIEW_MIN_STARS = 4;

export type TestimonialContent = { name: string; textEn: string; textHi: string; rating: number; consent: boolean };

/** What keeps a testimonial from being published (`name`, `textEn`, `textHi`, `consent`). */
export function testimonialProblems(t: TestimonialContent): string[] {
  const problems: string[] = [];
  for (const key of ["name", "textEn", "textHi"] as const) if (t[key].trim() === "") problems.push(key);
  if (!t.consent) problems.push("consent");
  return problems;
}

/** A city key in the page's language (an unknown key is left out). */
export function cityName(key: string | null, locale: Locale): string | null {
  return CITIES.find((c) => c.key === key)?.[locale] ?? null;
}
