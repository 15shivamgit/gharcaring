import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { adminAuditLog, profiles, session, twoFactor, user } from "@/lib/db/schema";
import { normalisePhone } from "./admin";

/*
 * `pnpm staff:mfa-reset --phone 98765xxxxx` (P8-T04, guides/05 §4.1, guides/07): a staff member
 * lost their authenticator and every backup code. Removes their second step and signs them out
 * everywhere; at the next sign-in they set it up again. Only for admin accounts. Audited.
 */

type SeedDb = MySql2Database<typeof schema>;
export type MfaResetResult = "reset" | "not_enrolled";

export async function resetStaffMfaByPhone(db: SeedDb, phoneInput: string): Promise<MfaResetResult> {
  const phone = normalisePhone(phoneInput);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: user.id, enabled: user.twoFactorEnabled, role: profiles.role })
      .from(user)
      .leftJoin(profiles, eq(profiles.id, user.id))
      .where(eq(user.phoneNumber, phone))
      .for("update");
    if (!row) throw new Error(`No account with ${phone}.`);
    if (row.role !== "admin") throw new Error(`${phone} is not a staff account.`);
    const [removed] = await tx.delete(twoFactor).where(eq(twoFactor.userId, row.id));
    if (!row.enabled && removed.affectedRows === 0) return "not_enrolled";
    await tx.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, row.id));
    await tx.delete(session).where(eq(session.userId, row.id));
    await tx.insert(adminAuditLog).values({ adminId: row.id, action: "staff.mfa_reset", targetTable: "profiles", targetId: row.id, payload: { via: "script" } });
    return "reset";
  });
}
