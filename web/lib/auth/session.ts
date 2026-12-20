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
import { mfaState, type MfaState } from "./mfa-rules";

export type AppSession = {
  userId: string;
  sessionId: string;
  phone: string;
  profile: Profile;
  actor: Actor;
  /** Staff two-step sign-in (P8-T04): "passed" for everyone else. */
  mfa: MfaState;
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
  // Staff: role, cities and permissions, re-read every request (AC-T01, 09 §2) — only for a session
  // that passed the two-step sign-in; without it nothing staff-only works (P8-T04, guides/05 §4.1).
  const mfa = mfaState(profile.role, Boolean(result.user.twoFactorEnabled), result.session.mfaVerifiedAt ?? null);
  const staff = profile.role === "admin" && mfa === "passed" ? await loadStaffAccess(result.user.id) : null;
  return {
    userId: result.user.id,
    sessionId: result.session.id,
    phone,
    profile,
    actor: { userId: result.user.id, role: profile.role, staff },
    mfa,
  };
});

/**
 * An e-mail / Google sign-in that has no mobile number yet (ADR-038): signed in to Better Auth, but
 * not to GharCare — `getSession()` is null for it. The sign-in steps send it to `/login/phone`.
 */
export const getPendingIdentity = cache(async (): Promise<{ userId: string; email: string } | null> => {
  if (!getDatabaseUrl()) return null;
  const result = await getAuth().api.getSession({ headers: await headers() });
  if (!result || (result.user as { phoneNumber?: string | null }).phoneNumber) return null;
  return { userId: result.user.id, email: result.user.email };
});

/**
 * Like getSession() but throws UNAUTHENTICATED. Redirects are added by requireRole (P1-T05).
 * A deleted account (signed in again, not restored yet) gets ACCOUNT_DELETED: nothing works
 * until it is restored (P8-T02).
 */
/**
 * getSession() for customer / partner actions and route handlers: a deleted account (signed in
 * again within 30 days, not restored yet) counts as signed out, so nothing but restoring works
 * (P8-T02, P8-T05). Delete / restore and sign-out keep using getSession().
 */
export async function getActiveSession(): Promise<AppSession | null> {
  const current = await getSession();
  return current && !current.profile.deletedAt ? current : null;
}

export async function requireSession(): Promise<AppSession> {
  const current = await getSession();
  if (!current) throw new AppError("UNAUTHENTICATED");
  if (current.profile.deletedAt) throw new AppError("ACCOUNT_DELETED");
  return current;
}

export function currentRole(current: AppSession | null) {
  return current?.profile.role ?? null;
}

