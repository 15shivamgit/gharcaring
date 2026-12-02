import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "@/lib/i18n/config";

/**
 * Locale routing: every page lives under /en or /hi.
 * A path without a locale is redirected to the remembered choice, else English (ADR-009).
 * (Better Auth session checks are added here in P1-T05 — ADR-030.)
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1];
  if (isLocale(first)) return NextResponse.next();

  const saved = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(saved) ? saved : defaultLocale;

  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Skip Next internals, API, service worker, metadata files and anything with a file extension.
    "/((?!_next|api|serwist|icons|manifest.webmanifest|robots.txt|sitemap.xml|icon.svg|apple-icon|.*\\..*).*)",
  ],
};
