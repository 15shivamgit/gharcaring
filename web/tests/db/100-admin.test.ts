import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, appSettings, bookings, profiles, user } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { setSetting } from "@/lib/data/settings";
import { getAdminDashboard } from "@/lib/data/admin-dashboard";
import { loadStaffAccess } from "@/lib/data/staff";
import { cancelBooking, createBooking } from "@/lib/services/bookings";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { normalisePhone, seedAdmin } from "@/db/seed/admin";
import { createTestMechanic, createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// P2-T09: admin dashboard numbers, staff-only access, admin_audit_log rows, the admin seed.

const db = requireDb();
const created: string[] = [];
let admin: Actor;
let customer: Actor & { addressId: string };
let categoryId: string;

// A fixed day nobody else books on: 08:30 IST on 10 Mar 2031.
const NOW = new Date("2031-03-10T03:00:00Z");
const DAY = "2031-03-10";

const rejectsForbidden = (p: Promise<unknown>) =>
  expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === "FORBIDDEN");

async function bookOn(date: string, now = NOW) {
  const b = await createBooking(
    customer,
    { categoryId, addressId: customer.addressId, scheduledDate: date, timeSlot: "15_18", issueTags: ["Not cooling"] },
    { now },
  );
  return b.id;
}

async function force(id: string, status: BookingStatus) {
  await db.update(bookings).set({ status }).where(eq(bookings.id, id));
}

beforeAll(async () => {
  await seedCatalog(db);
  categoryId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  const c = await createTestUser("customer");
  created.push(admin.userId, c.userId);
  const address = await createAddress(c, {
    label: "Home",
    line1: "Ward 7, Near Primary School",
    area: "Ulao",
    city: "Begusarai",
    pincode: "851134",
    lat: 25.4182,
    lng: 86.1272,
  });
  customer = { ...c, addressId: address.id };
});

afterAll(async () => {
  await db.delete(appSettings).where(eq(appSettings.key, "late_cancel_fee_paise"));
  await deleteTestUsers(created);
  await closeDb();
});

describe("getAdminDashboard", () => {
  it("staff only", async () => {
    await rejectsForbidden(getAdminDashboard(customer));
    const mechanic = await createTestMechanic("approved", []);
    created.push(mechanic.userId);
    await rejectsForbidden(getAdminDashboard(mechanic));
  });

  it("KPIs count today's scheduled bookings by status group", async () => {
    const before = (await getAdminDashboard(admin, { now: NOW })).kpis;
    const ids = await Promise.all([bookOn(DAY), bookOn(DAY), bookOn(DAY), bookOn(DAY), bookOn(DAY)]);
    await bookOn("2031-03-11", new Date("2031-03-11T03:00:00Z")); // another day: not counted (own clock: 5/day limit)
    await force(ids[1]!, "assigned");
    await force(ids[2]!, "on_the_way");
    await force(ids[3]!, "completed");
    await cancelBooking(admin, ids[4]!, "Customer asked on the phone");

    const after = (await getAdminDashboard(admin, { now: NOW })).kpis;
    expect({
      total: after.total - before.total,
      pending: after.pending - before.pending,
      inProgress: after.inProgress - before.inProgress,
      completed: after.completed - before.completed,
      cancelled: after.cancelled - before.cancelled,
    }).toEqual({ total: 5, pending: 1, inProgress: 2, completed: 1, cancelled: 1 });
  });

  it("a pending booking counts as needing attention after 10 minutes", async () => {
    const id = await bookOn("2031-03-12", new Date("2031-03-12T03:00:00Z"));
    const at = (minutes: number) => getAdminDashboard(admin, { now: new Date(Date.UTC(2031, 2, 12, 3, minutes)) });
    const early = await at(9);
    const late = await at(11);
    expect(late.stalePendingCount - early.stalePendingCount).toBe(1);
    await force(id, "assigned");
    expect((await at(11)).stalePendingCount).toBe(early.stalePendingCount);
  });

  it("recent activity lists the newest events with their booking code", async () => {
    const { recentEvents } = await getAdminDashboard(admin, { now: NOW });
    expect(recentEvents.length).toBeGreaterThan(0);
    expect(recentEvents[0]!.id).toBeGreaterThan(recentEvents.at(-1)!.id);
    expect(recentEvents[0]!.code).toMatch(/^GC\d{4}-\d{5}$/);
  });
});

describe("admin_audit_log", () => {
  const auditFor = (targetId: string) =>
    db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, targetId));

  it("a staff cancel is audited in the same change; a customer cancel is not", async () => {
    const staffCancelled = await bookOn("2031-03-13", new Date("2031-03-13T03:00:00Z"));
    await cancelBooking(admin, staffCancelled, "Duplicate");
    expect(await auditFor(staffCancelled)).toEqual([
      expect.objectContaining({ adminId: admin.userId, action: "booking.cancel", targetTable: "bookings", payload: { fromStatus: "pending", reason: "Duplicate" } }),
    ]);

    const ownCancelled = await bookOn("2031-03-13", new Date("2031-03-13T03:00:00Z"));
    await cancelBooking(customer, ownCancelled, null);
    expect(await auditFor(ownCancelled)).toEqual([]);
  });

  it("setting changes are audited", async () => {
    await setSetting(admin, "late_cancel_fee_paise", 3900);
    const rows = await db
      .select()
      .from(adminAuditLog)
      .where(and(eq(adminAuditLog.adminId, admin.userId), eq(adminAuditLog.action, "setting.update")));
    expect(rows.at(-1)).toMatchObject({ targetTable: "app_settings", targetId: "late_cancel_fee_paise", payload: { value: 3900 } });
  });
});

describe("seedAdmin (pnpm db:seed --admin)", () => {
  const profileOf = async (phone: string) => {
    const [row] = await db
      .select({ id: user.id, role: profiles.role, fullName: profiles.fullName, consentAt: profiles.consentAt })
      .from(user)
      .innerJoin(profiles, eq(profiles.id, user.id))
      .where(eq(user.phoneNumber, phone));
    if (row) created.push(row.id);
    return row;
  };

  it("accepts 10 digits or +91, rejects anything else", () => {
    expect(normalisePhone("98765 43210")).toBe("+919876543210");
    expect(normalisePhone("+919876543210")).toBe("+919876543210");
    expect(() => normalisePhone("12345")).toThrow();
    expect(() => normalisePhone("+15551234567")).toThrow();
  });

  it("creates a new admin without consent (they give it at first login), then is a no-op", async () => {
    const phone = randomPhone();
    expect(await seedAdmin(db, phone.slice(3), "Ops Lead")).toBe("created");
    const row = await profileOf(phone);
    expect(row).toMatchObject({ role: "admin", fullName: "Ops Lead", consentAt: null });
    const [grant] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, row!.id), eq(adminAuditLog.action, "admin.grant")));
    expect(grant!.payload).toEqual({ via: "seed", previousRole: null });
    // The owner: super admin for every city (AC-T01).
    expect(await loadStaffAccess(row!.id)).toMatchObject({ role: "super_admin", cities: [] });
    expect(await seedAdmin(db, phone)).toBe("exists");
  });

  it("promotes an existing customer, refuses a technician", async () => {
    const c = await createTestUser("customer");
    created.push(c.userId);
    expect(await seedAdmin(db, c.phone)).toBe("promoted");
    expect((await profileOf(c.phone))!.role).toBe("admin");
    expect((await loadStaffAccess(c.userId))?.role).toBe("super_admin");

    const m = await createTestMechanic("approved", []);
    created.push(m.userId);
    await expect(seedAdmin(db, m.phone)).rejects.toThrow(/technician/);
    const [still] = await db.select({ role: profiles.role }).from(profiles).where(inArray(profiles.id, [m.userId]));
    expect(still!.role).toBe("mechanic");
  });
});
