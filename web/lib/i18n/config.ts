/**
 * Locale settings shared by server code, client code and the proxy.
 * Default is English (ADR-009); Hindi is always one tap away.
 */
export const locales = ["en", "hi"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

/** Cookie that remembers the visitor's language choice. */
export const LOCALE_COOKIE = "NEXT_LOCALE";

export function isLocale(value: string | undefined | null): value is Locale {
  return value === "en" || value === "hi";
}

/** BCP-47 tags used for Intl formatting. */
export const intlLocale: Record<Locale, string> = {
  en: "en-IN",
  hi: "hi-IN",
};
