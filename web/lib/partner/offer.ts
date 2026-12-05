import { intlLocale, type Locale } from "@/lib/i18n/config";

/*
 * Small rules for the offer screen (P4-T08, 08 "Partner — Offer"). Pure, unit-tested.
 */

/** Distance for the offer card: "850 m" under 1 km (nearest 50 m), else km with one decimal. */
export function offerDistance(meters: number, locale: Locale): { unit: "m" | "km"; value: string } {
  if (meters < 950) return { unit: "m", value: String(Math.max(50, Math.round(meters / 50) * 50)) };
  return { unit: "km", value: new Intl.NumberFormat(intlLocale[locale], { maximumFractionDigits: 1 }).format(meters / 1000) };
}

/** Whole seconds left until `deadline` (both from the same clock), never below 0. */
export function secondsLeft(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** Screen readers hear the time left every 15 s and each of the last 10 seconds, not every second. */
export function announceSeconds(seconds: number): boolean {
  return seconds > 0 && (seconds <= 10 || seconds % 15 === 0);
}
