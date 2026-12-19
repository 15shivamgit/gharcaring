import "server-only";
import { and, asc, count, desc, eq, gte, inArray, lt, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { adminAuditLog, profiles, staffMembers } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, staffOf } from "@/lib/auth/permissions";
import { AUDIT_CSV_MAX, AUDIT_PAGE_SIZE, istDayEnd, istDayStart, visibleAuditors, type AuditFilters } from "@/lib/admin/audit";

/*
 * The audit log viewer (AC-T16, 09 §6.8), `audit.view`: a super admin or all-city staff see every
 * entry; a city-scoped ops manager their own and those of staff wholly inside their cities.
 * The CSV is super admin only.
 */

export type AuditRow = { id: number; createdAt: Date; staffId: string; staffName: string; action: string; targetTable: string; targetId: string | null; payload: unknown };
export type AuditPage = { rows: AuditRow[]; total: number; page: number; pages: number; staff: { id: string; name: string }[]; actions: string[]; tables: string[] };

/** The ids whose entries this viewer may read (null = all). */
async function scopeOf(actor: Actor): Promise<string[] | null> {
  const staff = staffOf(actor);
  if (!hasPermission(actor, "audit.view") || !staff) throw new AppError("FORBIDDEN");
  if (staff.role === "super_admin" || staff.cities.length === 0) return null;
  const rows = await requireDb().select({ userId: staffMembers.userId, cities: staffMembers.cities }).from(staffMembers);
  return visibleAuditors({ userId: actor.userId, role: staff.role, cities: staff.cities }, rows.map((r) => ({ userId: r.userId, cities: r.cities ?? [] })));
}

function where(scope: string[] | null, f: AuditFilters): SQL | undefined {
  const parts: (SQL | undefined)[] = [
    scope ? inArray(adminAuditLog.adminId, scope) : undefined,
    f.staff ? eq(adminAuditLog.adminId, f.staff) : undefined,
    f.action ? eq(adminAuditLog.action, f.action) : undefined,
    f.table ? eq(adminAuditLog.targetTable, f.table) : undefined,
    f.target ? eq(adminAuditLog.targetId, f.target) : undefined,
    f.from ? gte(adminAuditLog.createdAt, istDayStart(f.from)) : undefined,
    f.to ? lt(adminAuditLog.createdAt, istDayEnd(f.to)) : undefined,
  ];
  return and(...parts);
}

const ROW = {
  id: adminAuditLog.id,
  createdAt: adminAuditLog.createdAt,
  staffId: adminAuditLog.adminId,
  staffName: profiles.fullName,
  action: adminAuditLog.action,
  targetTable: adminAuditLog.targetTable,
  targetId: adminAuditLog.targetId,
  payload: adminAuditLog.payload,
};

export async function listAuditLog(actor: Actor, f: AuditFilters): Promise<AuditPage> {
  const scope = await scopeOf(actor);
  const db = requireDb();
  const filter = where(scope, f);
  const scoped = scope ? inArray(adminAuditLog.adminId, scope) : undefined;
  const [[{ total } = { total: 0 }], staff, actions, tables] = await Promise.all([
    db.select({ total: count() }).from(adminAuditLog).where(filter),
    db
      .selectDistinct({ id: adminAuditLog.adminId, name: profiles.fullName })
      .from(adminAuditLog)
      .innerJoin(profiles, eq(profiles.id, adminAuditLog.adminId))
      .where(scoped)
      .orderBy(asc(profiles.fullName)),
    db.selectDistinct({ action: adminAuditLog.action }).from(adminAuditLog).where(scoped).orderBy(asc(adminAuditLog.action)),
    db.selectDistinct({ table: adminAuditLog.targetTable }).from(adminAuditLog).where(scoped).orderBy(asc(adminAuditLog.targetTable)),
  ]);
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const page = Math.min(f.page, pages);
  const rows = await db
    .select(ROW)
    .from(adminAuditLog)
    .innerJoin(profiles, eq(profiles.id, adminAuditLog.adminId))
    .where(filter)
    .orderBy(desc(adminAuditLog.id))
    .limit(AUDIT_PAGE_SIZE)
    .offset((page - 1) * AUDIT_PAGE_SIZE);
  return {
    rows: rows.map((r) => ({ ...r, staffName: r.staffName ?? "" })),
    total,
    page,
    pages,
    staff: staff.map((s) => ({ id: s.id, name: s.name ?? "" })),
    actions: actions.map((a) => a.action),
    tables: tables.map((t) => t.table),
  };
}

/** The filtered rows for the CSV, newest first; one more than the cap, so the caller can tell (super admin). */
export async function auditRowsForCsv(actor: Actor, f: AuditFilters): Promise<AuditRow[]> {
  if (staffOf(actor)?.role !== "super_admin") throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select(ROW)
    .from(adminAuditLog)
    .innerJoin(profiles, eq(profiles.id, adminAuditLog.adminId))
    .where(where(null, f))
    .orderBy(desc(adminAuditLog.id))
    .limit(AUDIT_CSV_MAX + 1);
  return rows.map((r) => ({ ...r, staffName: r.staffName ?? "" }));
}
