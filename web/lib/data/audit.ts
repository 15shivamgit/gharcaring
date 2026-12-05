import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { adminAuditLog, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { isAdmin, type Actor } from "@/lib/auth/actor";

/*
 * Reading admin_audit_log (03-data-model §3). Staff only; becomes the `audit.view` permission
 * with staff roles (09-module-admin-console §2).
 */

export type AuditView = {
  id: number;
  action: string;
  adminName: string;
  payload: Record<string, unknown> | null;
  createdAt: Date;
};

/** What staff did to one record, newest first (e.g. a partner's approve / reject / suspend, P3-T05). */
export async function listAuditForTarget(actor: Actor, targetTable: string, targetId: string, { limit = 50 } = {}): Promise<AuditView[]> {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({
      id: adminAuditLog.id,
      action: adminAuditLog.action,
      payload: adminAuditLog.payload,
      createdAt: adminAuditLog.createdAt,
      fullName: profiles.fullName,
      phone: profiles.phone,
    })
    .from(adminAuditLog)
    .innerJoin(profiles, eq(profiles.id, adminAuditLog.adminId))
    .where(and(eq(adminAuditLog.targetTable, targetTable), eq(adminAuditLog.targetId, targetId)))
    .orderBy(desc(adminAuditLog.id))
    .limit(limit);
  return rows.map(({ fullName, phone, ...r }) => ({ ...r, adminName: fullName ?? phone }));
}
