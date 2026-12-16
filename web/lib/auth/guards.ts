import "server-only";
import { redirect } from "next/navigation";
import type { UserRole } from "@/lib/db/schema/enums";
import { getSession, type AppSession } from "./session";
import { postLoginPath } from "./next-url";
import { hasPermission, isStaff, type Permission } from "./permissions";

export type AppRole = UserRole;

/** Role, name and consent are all done (P1-T04). */
export function isOnboarded(session: AppSession): boolean {
  const p = session.profile;
  return Boolean(p.role && p.fullName && p.consentAt);
}

/**
 * Server guard for a surface (P1-T04/T05). Logged out → login; onboarding not finished →
 * the next onboarding step; wrong role → that user's own home. Returns the session otherwise.
 * `proxy.ts` already redirects requests without a session cookie (with `?next=`); this is the real check.
 * Staff whose session didn't pass the two-step sign-in go to its setup page (P8-T04).
 */
export async function requireRole(role: AppRole, locale: string): Promise<AppSession> {
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  if (session.profile.deletedAt || !isOnboarded(session) || session.profile.role !== role) {
    redirect(postLoginPath(session.profile, locale, null));
  }
  if (session.mfa !== "passed") redirect(`/${locale}/login/two-factor/setup`);
  return session;
}

/**
 * Admin page guard (AC-T01, 09 §2): a fully onboarded admin with `permission`. Without it, back to
 * the dashboard with "You don't have access to that page" (every staff role has dashboard.view; an
 * admin without an active staff row sees "No access" from the layout's AdminGate instead).
 */
export async function requirePermission(permission: Permission, locale: string): Promise<AppSession> {
  const session = await requireRole("admin", locale);
  if (!hasPermission(session.actor, permission)) {
    redirect(permission === "dashboard.view" || !isStaff(session.actor) ? `/${locale}/admin/no-access` : `/${locale}/admin?denied=1`);
  }
  return session;
}
