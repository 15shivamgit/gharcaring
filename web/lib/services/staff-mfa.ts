import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { adminAuditLog, session } from "@/lib/db/schema";

/*
 * Staff two-step sign-in (P8-T04, guides/05 §4.1). The two-factor plugin stores the authenticator;
 * GharCare signs the account out everywhere the step wasn't passed and keeps the audit trail.
 */

/** After the first code is accepted: every session of theirs without the step ends; audited. */
export async function completeMfaEnrolment(userId: string): Promise<{ endedSessions: number }> {
  return requireDb().transaction(async (tx) => {
    const [ended] = await tx.delete(session).where(and(eq(session.userId, userId), isNull(session.mfaVerifiedAt)));
    await tx.insert(adminAuditLog).values({ adminId: userId, action: "staff.mfa_enrolled", targetTable: "profiles", targetId: userId });
    return { endedSessions: ended.affectedRows };
  });
}
