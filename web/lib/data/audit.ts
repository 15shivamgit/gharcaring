import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { adminAuditLog, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, type Permission } from "@/lib/auth/permissions";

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

/** Who may see a record's history besides `audit.view`: whoever may see the record (09 §2). */
const VIEW_FOR: Partial<Record<string, Permission>> = { mechanics: "partner.view", bookings: "booking.view" };

/**
 * What staff did to one record, newest first (e.g. a partner's approve / reject / suspend, P3-T05).
 * The caller has loaded the record itself through its city-scoped reader first.
 */
export async function listAuditForTarget(actor: Actor, targetTable: string, targetId: string, { limit = 50 } = {}): Promise<AuditView[]> {
  const view = VIEW_FOR[targetTable];
  if (!hasPermission(actor, "audit.view") && !(view && hasPermission(actor, view))) throw new AppError("FORBIDDEN");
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
