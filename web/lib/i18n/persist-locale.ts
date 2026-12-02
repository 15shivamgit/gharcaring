import { LOCALE_COOKIE, type Locale } from "./config";

/** Browser-only: remembers the visitor's language for the proxy redirect (1 year). */
export function persistLocale(locale: Locale): void {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
}
