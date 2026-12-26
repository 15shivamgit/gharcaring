import { describe, expect, it } from "vitest";
import { staffRoles, type StaffRole } from "@/lib/db/schema/enums";
import type { Actor } from "./actor";
import { canApprovePartner, cityScope, hasPermission, isStaff, PERMISSIONS, ROLE_PERMISSIONS, seesFullPhones, staffOf } from "./permissions";

// AC-T01 (ADR-021, 09 §2): the permission matrix and the checks every admin function makes.

const staff = (role: StaffRole, cities: string[] = []): Actor => ({
  userId: "u1",
  role: "admin",
  staff: { role, cities, permissions: ROLE_PERMISSIONS[role] },
});

describe("the matrix (09 §2)", () => {
  it("super admin has every permission; every role can open the dashboard (so 'no access' can't loop)", () => {
    expect(ROLE_PERMISSIONS.super_admin).toEqual(PERMISSIONS);
    for (const role of staffRoles) expect(ROLE_PERMISSIONS[role]).toContain("dashboard.view");
  });

  it("only known permissions, none twice", () => {
    for (const role of staffRoles) {
      const perms = ROLE_PERMISSIONS[role];
      expect(new Set(perms).size).toBe(perms.length);
      for (const p of perms) expect(PERMISSIONS).toContain(p);
    }
  });

  it("whoever may cancel may also assign (the booking page shows both from one panel)", () => {
    for (const role of staffRoles) if (ROLE_PERMISSIONS[role].includes("booking.cancel")) expect(ROLE_PERMISSIONS[role]).toContain("booking.assign");
  });

  it("an ops agent runs bookings but not prices, settings or staff", () => {
    const ops = ROLE_PERMISSIONS.ops_agent;
    expect(ops).toEqual(expect.arrayContaining(["booking.view", "booking.assign", "booking.cancel", "booking.create_assisted"]));
    for (const p of ["catalog.edit", "settings.edit", "staff.manage", "booking.override", "partner.approve"] as const) expect(ops).not.toContain(p);
  });

  it("a content editor gets no prices, money or personal data", () => {
    const ce = ROLE_PERMISSIONS.content_editor;
    expect(ce).toEqual(["dashboard.view", "cms.edit", "cms.publish", "comms.templates", "reports.view"]);
    for (const p of ce) expect(p).not.toMatch(/^(booking|customer|partner|payment|payout|catalog)\./);
  });

  it("finance sees bookings and money but changes no booking", () => {
    const f = ROLE_PERMISSIONS.finance;
    expect(f).toEqual(expect.arrayContaining(["booking.view", "payment.view", "payment.refund", "payout.manage"]));
    expect(f).not.toContain("booking.cancel");
    expect(f).not.toContain("booking.assign");
  });

  it("bookings export (AC-T02): owner, ops manager and finance — not the desk or the field", () => {
    const exporters = staffRoles.filter((role) => ROLE_PERMISSIONS[role].includes("booking.export"));
    expect(exporters).toEqual(["super_admin", "ops_manager", "finance"]);
  });
});

describe("chat.moderate (P9-T13)", () => {
  it("hiding messages: whoever reads bookings except finance, which reads only", () => {
    expect(staffRoles.filter((role) => ROLE_PERMISSIONS[role].includes("chat.moderate"))).toEqual(["super_admin", "ops_manager", "ops_agent"]);
    for (const role of staffRoles) if (ROLE_PERMISSIONS[role].includes("chat.moderate")) expect(ROLE_PERMISSIONS[role]).toContain("booking.view");
    expect(ROLE_PERMISSIONS.finance).toContain("booking.view");
  });
});

describe("seesFullPhones (09 §2 PII masking)", () => {
  it("ops agents and field agents see numbers masked; other staff in full; non-staff never", () => {
    expect(staffRoles.filter((role) => !seesFullPhones(staff(role)))).toEqual(["ops_agent", "field_agent"]);
    expect(seesFullPhones({ userId: "c", role: "customer" })).toBe(false);
    expect(seesFullPhones(null)).toBe(false);
  });
});

describe("hasPermission", () => {
  it("needs an admin with an active staff row that has the permission", () => {
    expect(hasPermission(staff("ops_agent"), "booking.view")).toBe(true);
    expect(hasPermission(staff("ops_agent"), "catalog.edit")).toBe(false);
    expect(hasPermission({ userId: "u1", role: "admin" }, "dashboard.view")).toBe(false); // no staff row
    expect(hasPermission({ userId: "u1", role: "admin", staff: null }, "dashboard.view")).toBe(false);
    expect(hasPermission({ ...staff("super_admin"), role: "customer" }, "booking.view")).toBe(false);
    expect(hasPermission(null, "booking.view")).toBe(false);
    expect(hasPermission(undefined, "booking.view")).toBe(false);
  });

  it("checks the city when one is given: empty scope = every city; a record with no city is in every scope", () => {
    const begusarai = staff("ops_agent", ["Begusarai"]);
    expect(hasPermission(begusarai, "booking.view", "Begusarai")).toBe(true);
    expect(hasPermission(begusarai, "booking.view", "Patna")).toBe(false);
    expect(hasPermission(begusarai, "booking.view")).toBe(true); // before a scoped list query
    expect(hasPermission(begusarai, "partner.view", null)).toBe(true);
    expect(hasPermission(staff("ops_agent"), "booking.view", "Patna")).toBe(true);
  });

  it("uses the permissions the session read from MySQL, not the code matrix", () => {
    const actor: Actor = { userId: "u1", role: "admin", staff: { role: "ops_agent", cities: [], permissions: ["dashboard.view"] } };
    expect(hasPermission(actor, "booking.view")).toBe(false);
  });
});

it("staffOf / isStaff / cityScope", () => {
  expect(staffOf(staff("finance"))?.role).toBe("finance");
  expect(staffOf({ userId: "u1", role: "mechanic" })).toBeNull();
  expect(isStaff(staff("content_editor"))).toBe(true);
  expect(isStaff({ userId: "u1", role: "admin" })).toBe(false);
  expect(cityScope(staff("ops_agent", ["Begusarai", "Patna"]))).toEqual(["Begusarai", "Patna"]);
  expect(cityScope(staff("ops_agent"))).toBeNull();
  expect(cityScope(null)).toBeNull();
});

describe("canApprovePartner", () => {
  it("partner.approve, in the partner's city", () => {
    expect(canApprovePartner(staff("ops_manager", ["Begusarai"]), false, "Begusarai")).toBe(true);
    expect(canApprovePartner(staff("ops_manager", ["Begusarai"]), false, "Patna")).toBe(false);
  });

  it("a field agent only while field_can_approve is on, and only in their cities", () => {
    const field = staff("field_agent", ["Begusarai"]);
    expect(canApprovePartner(field, false, "Begusarai")).toBe(false);
    expect(canApprovePartner(field, true, "Begusarai")).toBe(true);
    expect(canApprovePartner(field, true, "Patna")).toBe(false);
    expect(canApprovePartner(field, true)).toBe(true); // before the partner is loaded
    expect(canApprovePartner(staff("ops_agent"), true, "Begusarai")).toBe(false);
    expect(canApprovePartner(null, true)).toBe(false);
  });
});
