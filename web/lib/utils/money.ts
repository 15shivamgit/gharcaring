import { intlLocale, type Locale } from "@/lib/i18n/config";

/**
 * Money is stored as integer paise everywhere (ADR-012).
 * ₹199 = 19900 paise.
 */
export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

/**
 * Formats paise as Indian rupees: 19900 → "₹199", 150050 → "₹1,500.50".
 * Decimals are shown only when the amount has paise.
 */
export function formatINR(paise: number, locale: Locale = "en"): string {
  const rupees = paiseToRupees(paise);
  const hasFraction = !Number.isInteger(rupees);
  return new Intl.NumberFormat(intlLocale[locale], {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
    numberingSystem: "latn",
  }).format(rupees);
}
