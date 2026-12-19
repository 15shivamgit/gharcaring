import { describe, expect, it } from "vitest";
import { auditCsv, auditDetails, auditHref, istDayEnd, istDayStart, parseAuditFilters, showValue, visibleAuditors } from "./audit";

// AC-T16 (09 §6.8): the audit log viewer's Details, scope and CSV.

describe("audit details", () => {
  it("before / after → only what changed, nested fields as paths", () => {
    const d = auditDetails({
      before: { title: "Old", hours: { open: "09:00", close: "18:00" }, tags: ["a"], gone: 1 },
      after: { title: "New", hours: { open: "09:00", close: "19:00" }, tags: ["a"], added: true },
      city: "Begusarai",
    });
    expect(d.changes).toEqual([
      { path: "title", before: "Old", after: "New" },
      { path: "hours.close", before: "18:00", after: "19:00" },
      { path: "gone", before: "1", after: "—" },
      { path: "added", before: "—", after: "true" },
    ]);
    expect(d.fields).toEqual([{ path: "city", value: "Begusarai" }]);
  });

  it("a create (before null) or delete (no after); a payload without before / after; nothing", () => {
    expect(auditDetails({ before: null, after: { name: "X" } }).changes).toEqual([
      { path: "value", before: "null", after: "—" },
      { path: "name", before: "—", after: "X" },
    ]);
    expect(auditDetails({ before: { name: "X" } }).changes).toEqual([{ path: "name", before: "X", after: "—" }]);
    expect(auditDetails({ reason: "no show", amountPaise: 5000, meta: {} })).toEqual({
      changes: [],
      fields: [
        { path: "reason", value: "no show" },
        { path: "amountPaise", value: "5000" },
        { path: "meta", value: "{}" },
      ],
    });
    expect(auditDetails(null)).toEqual({ changes: [], fields: [] });
    expect(auditDetails("text")).toEqual({ changes: [], fields: [{ path: "value", value: "text" }] });
  });

  it("long values are cut; at most 100 lines", () => {
    expect(showValue("x".repeat(300))).toHaveLength(200);
    expect(showValue("x".repeat(300)).endsWith("…")).toBe(true);
    const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`k${i}`, i]));
    expect(auditDetails({ before: {}, after: many }).changes).toHaveLength(100);
    expect(auditDetails(many).fields).toHaveLength(100);
  });
});

describe("whose entries a viewer sees", () => {
  const staff = [
    { userId: "a", cities: ["Patna"] },
    { userId: "b", cities: ["Patna", "Begusarai"] },
    { userId: "c", cities: [] },
    { userId: "d", cities: ["Begusarai"] },
  ];
  it("everyone's for a super admin or all-city staff; else own + staff wholly inside their cities", () => {
    expect(visibleAuditors({ userId: "s", role: "super_admin", cities: ["Patna"] }, staff)).toBeNull();
    expect(visibleAuditors({ userId: "m", role: "ops_manager", cities: [] }, staff)).toBeNull();
    expect(visibleAuditors({ userId: "m", role: "ops_manager", cities: ["Patna"] }, staff)).toEqual(["m", "a"]);
    expect(visibleAuditors({ userId: "a", role: "ops_manager", cities: ["Patna"] }, staff)).toEqual(["a"]);
    expect(visibleAuditors({ userId: "m", role: "ops_manager", cities: ["Patna", "Begusarai"] }, staff)).toEqual(["m", "a", "b", "d"]);
  });
});

describe("audit CSV", () => {
  it("one line per entry, formula-safe", () => {
    const csv = auditCsv([
      { createdAt: "2026-12-19T10:00:00.000Z", staff: "=Asha", action: "booking.cancel", targetTable: "bookings", targetId: "b1", payload: { reason: "x, y" } },
      { createdAt: "2026-12-19T09:00:00.000Z", staff: "Ravi", action: "setting.update", targetTable: "app_settings", targetId: null, payload: null },
    ]);
    expect(csv).toBe(
      '\uFEFFtime_utc,staff,action,target_table,target_id,payload\r\n2026-12-19T10:00:00.000Z,\'=Asha,booking.cancel,bookings,b1,"{""reason"":""x, y""}"\r\n2026-12-19T09:00:00.000Z,Ravi,setting.update,app_settings,,\r\n',
    );
  });
});

describe("audit filters", () => {
  it("keeps well-formed values and drops the rest", () => {
    expect(parseAuditFilters({ staff: "0193-abc", action: "booking.cancel", table: "bookings", target: "x1", from: "2026-12-01", to: ["2026-12-19"], page: "3" })).toEqual({
      staff: "0193-abc",
      action: "booking.cancel",
      table: "bookings",
      target: "x1",
      from: "2026-12-01",
      to: "2026-12-19",
      page: 3,
    });
    expect(parseAuditFilters({ staff: "a b", action: "DROP TABLE", table: "x;y", target: "x".repeat(37), from: "1 Dec", to: 5, page: "0" })).toEqual({
      staff: null,
      action: null,
      table: null,
      target: null,
      from: null,
      to: null,
      page: 1,
    });
    expect(parseAuditFilters({ page: "1001" }).page).toBe(1);
    expect(parseAuditFilters({ page: "2.5" }).page).toBe(1);
  });

  it("IST days and links", () => {
    expect(istDayStart("2026-12-19").toISOString()).toBe("2026-12-18T18:30:00.000Z");
    expect(istDayEnd("2026-12-19").toISOString()).toBe("2026-12-19T18:30:00.000Z");
    expect(auditHref("/en/admin/audit", {})).toBe("/en/admin/audit");
    expect(auditHref("/en/admin/audit", { action: "booking.cancel", staff: null, page: 1 })).toBe("/en/admin/audit?action=booking.cancel");
    expect(auditHref("/en/admin/audit", { table: "bookings", target: "b1", page: 2 })).toBe("/en/admin/audit?table=bookings&target=b1&page=2");
  });
});
