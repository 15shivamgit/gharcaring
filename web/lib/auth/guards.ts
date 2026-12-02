import "server-only";
import { redirect } from "next/navigation";
import type { UserRole } from "@/lib/db/schema/enums";
import { getSession, type AppSession } from "./session";
import { postLoginPath } from "./next-url";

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
 */
export async function requireRole(role: AppRole, locale: string): Promise<AppSession> {
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  if (!isOnboarded(session) || session.profile.role !== role) {
    redirect(postLoginPath(session.profile, locale, null));
  }
  return session;
}
