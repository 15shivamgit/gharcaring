import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { AppError } from "@/lib/errors";
import { ensureProfile } from "@/lib/data/profiles";
import type { Profile } from "@/lib/db/schema";
import { getDatabaseUrl } from "@/lib/db/env";
import { getAuth } from "./config";
import { loadStaffAccess } from "@/lib/data/staff";
import type { Actor } from "./actor";

export type AppSession = {
  userId: string;
  sessionId: string;
  phone: string;
  profile: Profile;
  actor: Actor;
};

/** Current session + profile, or null. Deduplicated per request. */
export const getSession = cache(async (): Promise<AppSession | null> => {
  if (!getDatabaseUrl()) return null; // no database configured (e.g. CI build smoke tests)
  const result = await getAuth().api.getSession({ headers: await headers() });
  if (!result) return null;

  const phone = (result.user as { phoneNumber?: string | null }).phoneNumber;
  if (!phone) return null; // GharCare only has phone logins

  // The sign-up hook normally creates the profile; this covers a hook that failed midway.
  const profile = await ensureProfile(result.user.id, phone);
  // Staff: role, cities and permissions, re-read every request (AC-T01, 09 §2).
  const staff = profile.role === "admin" ? await loadStaffAccess(result.user.id) : null;
  return {
    userId: result.user.id,
    sessionId: result.session.id,
    phone,
    profile,
    actor: { userId: result.user.id, role: profile.role, staff },
  };
});

/**
 * Like getSession() but throws UNAUTHENTICATED. Redirects are added by requireRole (P1-T05).
 * A deleted account (signed in again, not restored yet) gets ACCOUNT_DELETED: nothing works
 * until it is restored (P8-T02).
 */
export async function requireSession(): Promise<AppSession> {
  const current = await getSession();
  if (!current) throw new AppError("UNAUTHENTICATED");
  if (current.profile.deletedAt) throw new AppError("ACCOUNT_DELETED");
  return current;
}

export function currentRole(current: AppSession | null) {
  return current?.profile.role ?? null;
}

