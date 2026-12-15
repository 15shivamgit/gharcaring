import type { AppLocale, UserRole } from "@/lib/db/schema/enums";

/**
 * Returns `next` only if it is a same-site path inside the app, e.g. `/en/services/ac-repair`.
 * Anything else (absolute URLs, `//evil.com`, `/\evil`, login pages, junk) → null.
 */
export function safeNextPath(next: unknown): string | null {
  if (typeof next !== "string" || next.length === 0 || next.length > 512) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  let url: URL;
  try {
    url = new URL(next, "http://gharcare.local");
  } catch {
    return null;
  }
  if (url.origin !== "http://gharcare.local") return null;
  if (!/^\/(en|hi)(\/|$)/.test(url.pathname)) return null;
  if (/^\/(en|hi)\/login(\/|$)/.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

/**
 * True when the user started login from a booking/service page, so they are clearly a customer
 * and the role page can be skipped (P1-T04).
 */
export function isCustomerIntent(next: string | null): boolean {
  return next !== null && /^\/(en|hi)\/(services|app)(\/|\?|$)/.test(next);
}

type ProfileState = {
  role: UserRole | null;
  fullName: string | null;
  consentAt: Date | null;
  /** Saved language (P1-T06). Once onboarded, the user lands in it on any device. */
  preferredLocale?: AppLocale;
  /** The user deleted their account (P8-T02): only the restore screen opens. */
  deletedAt?: Date | null;
};

/** `/en/services/x` → `/hi/services/x` (input must already be a safe app path). */
export function withLocale(path: string, locale: string): string {
  return path.replace(/^\/(en|hi)(?=\/|\?|#|$)/, `/${locale}`);
}

const ROLE_HOME: Record<UserRole, string> = {
  customer: "app",
  mechanic: "partner",
  admin: "admin",
};

/** Paths a role may be sent back to via `?next=`. */
function allowedFor(role: UserRole, locale: string, path: string): boolean {
  const own = `/${locale}/${ROLE_HOME[role]}`;
  const onSurface = (base: string) => path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`);
  const isAppSurface = ["app", "partner", "admin"].some((s) => onSurface(`/${locale}/${s}`));
  // Public pages (home, services, …) are fine for everyone; app surfaces only for their role.
  return !isAppSurface || onSurface(own);
}

/**
 * Where to go after a successful login (P1-T04 router):
 * a deleted account → the restore screen (P8-T02); no role → role page; no name/consent →
 * profile page; then `next` or the role's home,
 * in the user's saved language (onboarding steps stay in the language they started in).
 */
export function postLoginPath(profile: ProfileState, locale: string, next: string | null): string {
  if (profile.deletedAt) return `/${locale}/login/restore`;
  const keepNext = next ? `?next=${encodeURIComponent(next)}` : "";
  if (!profile.role) return `/${locale}/login/role${keepNext}`;
  if (!profile.fullName || !profile.consentAt) return `/${locale}/login/profile${keepNext}`;
  const target = profile.preferredLocale ?? locale;
  const localisedNext = next ? withLocale(next, target) : null;
  if (localisedNext && allowedFor(profile.role, target, localisedNext)) return localisedNext;
  return `/${target}/${ROLE_HOME[profile.role]}`;
}
