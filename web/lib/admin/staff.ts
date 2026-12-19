import { CITIES } from "@/lib/catalog/cities";
import type { Locale } from "@/lib/i18n/config";

/* Staff & roles display helpers (AC-T17, 09 §6.8). */

/** Our cities for the staff forms: the stored English name and its label in this language. */
export function staffCityOptions(locale: Locale): { value: string; label: string }[] {
  return CITIES.map((c) => ({ value: c.en, label: locale === "hi" ? c.hi : c.en }));
}

/** A staff member's cities for display; none = every city. */
export function staffCitiesText(cities: string[], locale: Locale, all: string): string {
  if (cities.length === 0) return all;
  const options = staffCityOptions(locale);
  return cities.map((city) => options.find((o) => o.value === city)?.label ?? city).join(", ");
}
