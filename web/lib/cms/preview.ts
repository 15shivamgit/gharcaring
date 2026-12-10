import { locales } from "@/lib/i18n/config";

/*
 * Where the CMS preview may send a staff member (AC-T09): an internal path that starts with a
 * locale, e.g. `/en` or `/hi/services/ac-repair?city=patna`. Anything else (another site,
 * `//host`, back-slashes, a scheme) is refused, so the preview link can't be an open redirect.
 */

const PATH = new RegExp(String.raw`^/(?:${locales.join("|")})(?:/[A-Za-z0-9\-._~%/]*)?(?:\?[A-Za-z0-9\-._~%&=+]*)?$`);

export function previewPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300 || value.includes("//")) return null;
  return PATH.test(value) ? value : null;
}
