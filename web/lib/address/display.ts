import { CITIES } from "@/lib/catalog/services";
import type { Locale } from "@/lib/i18n/config";

/*
 * How saved labels and cities map to the form's choices and to text on screen (P1-T08).
 * Stored values stay language-neutral: preset labels as "Home"/"Office", known cities by their
 * English name; anything else is the user's own text.
 */

export const LABEL_PRESETS = { home: "Home", office: "Office" } as const;
export type LabelChoice = keyof typeof LABEL_PRESETS | "other";

export function labelChoice(label: string | null | undefined): LabelChoice {
  if (!label || label === LABEL_PRESETS.home) return "home";
  if (label === LABEL_PRESETS.office) return "office";
  return "other";
}

export function labelFromChoice(choice: string, custom: string): string {
  if (choice === "home" || choice === "office") return LABEL_PRESETS[choice];
  return custom;
}

export function displayLabel(label: string, t: { home: string; office: string }): string {
  if (label === LABEL_PRESETS.home) return t.home;
  if (label === LABEL_PRESETS.office) return t.office;
  return label;
}

export type CityKey = (typeof CITIES)[number]["key"];

/** Form value for a stored city: a known city's key, or "other" for anything typed. */
export function cityChoice(city: string | null | undefined): CityKey | "other" {
  if (!city) return CITIES.find((c) => c.pilot)!.key;
  const known = CITIES.find((c) => c.en.toLowerCase() === city.toLowerCase() || c.hi === city);
  return known ? known.key : "other";
}

export function cityFromChoice(choice: string, custom: string): string {
  return CITIES.find((c) => c.key === choice)?.en ?? custom;
}

export function displayCity(city: string, locale: Locale): string {
  const known = CITIES.find((c) => c.en.toLowerCase() === city.toLowerCase());
  return known ? known[locale] : city;
}

/** One line for cards, dialogs and the picker: "House 12, Vishnupur, Begusarai 851101". */
export function addressSummary(
  a: { line1: string; area: string; city: string; pincode: string },
  locale: Locale,
): string {
  return `${a.line1}, ${a.area}, ${displayCity(a.city, locale)} ${a.pincode}`;
}
