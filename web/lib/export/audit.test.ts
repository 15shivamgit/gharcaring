import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { parseAuditFilters } from "@/lib/admin/audit";

// AC-T16 (09 §6.8): the audit log CSV — the cap and its own audit row; the query is test:db (620).

const data = vi.hoisted(() => ({ auditRowsForCsv: vi.fn() }));
const audit = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/data/admin-audit", () => data);
vi.mock("@/lib/services/audit", () => audit);
vi.mock("@/lib/db/client", () => ({ requireDb: () => "db" }));
const { exportAuditLog } = await import("./audit");
const { AUDIT_CSV_MAX } = await import("@/lib/admin/audit");

const owner: Actor = { userId: "u1", role: "admin", staff: { role: "super_admin", cities: [], permissions: ROLE_PERMISSIONS.super_admin } };
const row = (i: number) => ({ id: i, createdAt: new Date("2026-12-19T10:00:00Z"), staffId: "s1", staffName: "Asha", action: "booking.cancel", targetTable: "bookings", targetId: `b${i}`, payload: null });

beforeEach(() => vi.clearAllMocks());

describe("exportAuditLog", () => {
  it("the filtered rows as CSV, audited with the filters (not the page) and the count", async () => {
    data.auditRowsForCsv.mockResolvedValue([row(1)]);
    const filters = parseAuditFilters({ action: "booking.cancel", page: "3" });
    const out = await exportAuditLog(owner, filters);
    expect(data.auditRowsForCsv).toHaveBeenCalledWith(owner, filters);
    expect(out).toMatchObject({ rows: 1, capped: false });
    expect(out.filename).toMatch(/^gharcare-audit-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(out.csv).toContain("2026-12-19T10:00:00.000Z,Asha,booking.cancel,bookings,b1,");
    expect(audit.writeAudit).toHaveBeenCalledWith("db", owner, {
      action: "audit.export",
      targetTable: "admin_audit_log",
      payload: { filters: { staff: null, action: "booking.cancel", table: null, target: null, from: null, to: null }, rows: 1, capped: false },
    });
  });

  it("stops at the cap and says so", async () => {
    data.auditRowsForCsv.mockResolvedValue(Array.from({ length: AUDIT_CSV_MAX + 1 }, (_, i) => row(i)));
    const out = await exportAuditLog(owner, parseAuditFilters({}));
    expect(out).toMatchObject({ rows: AUDIT_CSV_MAX, capped: true });
  });
});
