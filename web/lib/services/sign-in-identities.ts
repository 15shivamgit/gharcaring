import "server-only";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { account, profiles, user } from "@/lib/db/schema";
import { isPlaceholderEmail } from "@/lib/auth/email";

/*
 * E-mail / Google sign-in identities (P8-T16, ADR-038). An e-mail-code or Google sign-in without a
 * mobile number makes an "identity-only" user: no phone, no profile, no access. When the same browser
 * then verifies a number, `attachSignInIdentity` moves that identity onto the number's account —
 * the Google link, and a verified e-mail in place of the placeholder — and deletes the identity-only
 * user. Never onto a staff account (staff sign in with phone OTP + authenticator only).
 */

export type AttachResult = "attached" | "staff" | "skipped";

/** Identity-only users older than this are deleted by the daily purge. */
export const IDENTITY_ONLY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PURGE_MAX = 500;

export async function attachSignInIdentity(fromUserId: string, toUserId: string): Promise<AttachResult> {
  if (fromUserId === toUserId) return "skipped";
  return withTxRetry(() => requireDb().transaction(async (tx) => {
    const rows = await tx
      .select({ id: user.id, email: user.email, emailVerified: user.emailVerified, phone: user.phoneNumber })
      .from(user)
      .where(inArray(user.id, [fromUserId, toUserId]))
      .for("update");
    const from = rows.find((r) => r.id === fromUserId);
    const to = rows.find((r) => r.id === toUserId);
    // Only an identity-only user moves, and only onto an account with a number.
    if (!from || !to || from.phone !== null || to.phone === null) return "skipped";
    const [role] = await tx.select({ role: profiles.role }).from(profiles).where(eq(profiles.id, toUserId)).limit(1);
    // The identity-only user's own profile would mean it is a real account: leave it alone.
    const [ownProfile] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, fromUserId)).limit(1);
    if (ownProfile) return "skipped";

    if (role?.role === "admin") {
      // Staff: the e-mail / Google identity is dropped, never attached.
      await tx.delete(user).where(eq(user.id, fromUserId)); // sessions and accounts cascade
      return "staff";
    }

    // Move the Google (or other provider) links the account doesn't have yet; drop the rest.
    const theirs = await tx.select({ id: account.id, providerId: account.providerId }).from(account).where(eq(account.userId, fromUserId));
    const mine = new Set(
      (await tx.select({ providerId: account.providerId }).from(account).where(eq(account.userId, toUserId))).map((a) => a.providerId),
    );
    const movable = theirs.filter((a) => !mine.has(a.providerId)).map((a) => a.id);
    if (movable.length > 0) await tx.update(account).set({ userId: toUserId }).where(inArray(account.id, movable));

    // The e-mail is unique: free it first, then give it to the account if it only has the placeholder.
    await tx.delete(user).where(eq(user.id, fromUserId));
    if (from.emailVerified && !isPlaceholderEmail(from.email) && isPlaceholderEmail(to.email)) {
      await tx.update(user).set({ email: from.email, emailVerified: true }).where(eq(user.id, toUserId));
    }
    return "attached";
  }));
}

/** Daily (purge-location-data cron): identity-only users that never added a number within 7 days. */
export async function purgeIdentityOnlyUsers(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - IDENTITY_ONLY_TTL_MS);
  const db = requireDb();
  const stale = await db
    .select({ id: user.id })
    .from(user)
    .leftJoin(profiles, eq(profiles.id, user.id))
    .where(and(isNull(user.phoneNumber), isNull(profiles.id), lt(user.createdAt, before)))
    .limit(PURGE_MAX);
  if (stale.length === 0) return 0;
  const ids = stale.map((s) => s.id);
  // Re-check inside the delete: a number added meanwhile keeps the user.
  const [result] = (await db.execute(
    sql`DELETE FROM ${user} WHERE ${inArray(user.id, ids)} AND ${isNull(user.phoneNumber)} AND NOT EXISTS (SELECT 1 FROM ${profiles} WHERE ${profiles.id} = ${user.id})`,
  )) as unknown as [{ affectedRows?: number }];
  return Number(result.affectedRows ?? 0);
}
