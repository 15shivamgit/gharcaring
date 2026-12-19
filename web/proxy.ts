import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { findRedirect } from "@/lib/redirects/runtime";
import { mysqlRedirectStore } from "@/lib/redirects/mysql-store";

/** Signed-in surfaces. The real role check is RoleGate/requireRole (lib/auth/guards.ts). */
const PROTECTED = /^\/(en|hi)\/(app|partner|admin)(\/|$)/;

/**
 * 0. Redirect manager (AC-T21): an old address (with or without a locale) goes to its new one in
 *    one hop, from an in-memory copy of the `redirects` table (lib/redirects/runtime.ts).
 * 1. Locale routing: every page lives under /en or /hi. A path without a locale is redirected
 *    to the remembered choice, else English (ADR-009).
 * 2. Cheap auth redirect (P1-T05): no session cookie on a signed-in surface → login with `?next=`.
 *    Cookie presence only — never trust it for access; the server guard validates the session.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const first = pathname.split("/")[1];
  const saved = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(saved) ? saved : defaultLocale;

  const store = request.method === "GET" || request.method === "HEAD" ? mysqlRedirectStore() : null;
  const moved = store ? await findRedirect(store, pathname, locale) : null;
  if (moved) {
    const url = request.nextUrl.clone(); // keeps the query string
    url.pathname = moved.pathname;
    return NextResponse.redirect(url, moved.status);
  }

  if (!isLocale(first)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
    return NextResponse.redirect(url);
  }

  if (PROTECTED.test(pathname) && !getSessionCookie(request, { cookiePrefix: "gharcare" })) {
    const url = request.nextUrl.clone();
    url.pathname = `/${first}/login`;
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Skip Next internals, API, service worker, metadata files and anything with a file extension.
    "/((?!_next|api|serwist|icons|manifest.webmanifest|robots.txt|sitemap.xml|icon.svg|apple-icon|.*\\..*).*)",
  ],
};
