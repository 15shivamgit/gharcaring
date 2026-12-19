import "server-only";
import { requireDb } from "@/lib/db/client";
import type { Actor } from "@/lib/auth/actor";
import { writeAudit } from "@/lib/services/audit";
import { auditRowsForCsv } from "@/lib/data/admin-audit";
import { AUDIT_CSV_MAX, auditCsv, type AuditFilters } from "@/lib/admin/audit";
import { todayIST } from "@/lib/utils/dates";

/** The audit log viewer's CSV (AC-T16, 09 §6.8): super admin, the filtered rows, audited `audit.export`. */
export async function exportAuditLog(actor: Actor, filters: AuditFilters) {
  const fetched = await auditRowsForCsv(actor, filters);
  const capped = fetched.length > AUDIT_CSV_MAX;
  const rows = capped ? fetched.slice(0, AUDIT_CSV_MAX) : fetched;
  const csv = auditCsv(rows.map((r) => ({ ...r, staff: r.staffName, createdAt: r.createdAt.toISOString() })));
  const { page: _page, ...shown } = filters;
  await writeAudit(requireDb(), actor, { action: "audit.export", targetTable: "admin_audit_log", payload: { filters: shown, rows: rows.length, capped } });
  return { filename: `gharcare-audit-${todayIST()}.csv`, csv, rows: rows.length, capped };
}
