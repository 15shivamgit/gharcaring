import "server-only";
import type { Db, Tx } from "@/lib/db/client";
import { adminAuditLog } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { isStaff } from "@/lib/auth/permissions";

/*
 * admin_audit_log writer (03-data-model §3). Every admin service function calls this with its own
 * transaction, so the change and its audit row commit or roll back together.
 */

export type AuditEntry = {
  /** Dotted verb: `booking.cancel`, `setting.update`, `category.create`, `category.update`… */
  action: string;
  targetTable: string;
  targetId?: string | null;
  payload?: Record<string, unknown> | null;
};

export async function writeAudit(tx: Tx | Db, actor: Actor, entry: AuditEntry): Promise<void> {
  if (!isStaff(actor)) return; // only staff actions are audited
  await tx.insert(adminAuditLog).values({
    adminId: actor.userId,
    action: entry.action,
    targetTable: entry.targetTable,
    targetId: entry.targetId ?? null,
    payload: entry.payload ?? null,
  });
}
