import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { todayIST } from "@/lib/utils/dates";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookings, integrationCounters, privacyRequests, profiles } from "@/lib/db/schema";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { auditRowsForCsv, listAuditLog } from "@/lib/data/admin-audit";
import { countPrivacyDueSoon, getPrivacyRequest, listPrivacyRequests, openPrivacyRequestsOf } from "@/lib/data/admin-privacy";
import { countRedIntegrations, getIntegrationsHealth } from "@/lib/data/admin-health";
import { completePrivacyRequest, createPrivacyRequest, deleteForPrivacyRequest, rejectPrivacyRequest } from "@/lib/services/privacy-requests";
import { runCronJob } from "@/lib/cron/run";
import { countIntegrationError } from "@/lib/system/counters";
import { parseAuditFilters } from "@/lib/admin/audit";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T16 (09 §6.8): the audit log viewer's scope and filters, the privacy request queue (log, done,
// reject, delete the account), and Integrations health (cron runs, maps errors).

const db = requireDb();
const created: string[] = [];
const TAG = Date.now().toString(36);
const CITY_A = `SysA${TAG}`;
const CITY_B = `SysB${TAG}`;
const NOW = new Date();
const DAY = 24 * 60 * 60_000;

let owner: Actor;
let manager: Actor;
let inside: Actor;
let wider: Actor;
let everywhere: Actor;
let finance: Actor;
let customer: Actor;
let busyCustomer: Actor;
let acId: string;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function entry(by: Actor, action: string, payload: Record<string, unknown> | null = null) {
  await db.insert(adminAuditLog).values({ adminId: by.userId, action, targetTable: "app_settings", targetId: null, payload });
}

async function booking(of: Actor, status: "pending" | "cancelled") {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: of.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: CITY_A, pincode: "851134" },
    scheduledDate: "2026-12-30",
    timeSlot: "09_12",
    issueTags: [],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: of.userId,
    flags: [],
  });
  return id;
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await createTestStaff("super_admin");
  manager = await createTestStaff("ops_manager", [CITY_A]);
  inside = await createTestStaff("ops_agent", [CITY_A]);
  wider = await createTestStaff("ops_agent", [CITY_A, CITY_B]);
  everywhere = await createTestStaff("ops_agent", []);
  finance = await createTestStaff("finance");
  customer = await createTestUser("customer");
  busyCustomer = await createTestUser("customer");
  created.push(owner.userId, manager.userId, inside.userId, wider.userId, everywhere.userId, finance.userId, customer.userId, busyCustomer.userId);
  await db.update(profiles).set({ fullName: `Kiran ${TAG}` }).where(eq(profiles.id, customer.userId));
});

afterAll(async () => {
  await db.delete(integrationCounters).where(eq(integrationCounters.day, "2099-01-01"));
  await deleteTestUsers(created);
  await closeDb();
});

describe("audit log viewer", () => {
  it("a city-scoped ops manager sees their own entries and those of staff wholly inside their cities", async () => {
    for (const [who, tag] of [
      [manager, "manager"],
      [inside, "inside"],
      [wider, "wider"],
      [everywhere, "everywhere"],
      [owner, "owner"],
    ] as const)
      await entry(who, `test.${TAG}_${tag}`);

    const seen = await listAuditLog(manager, parseAuditFilters({}));
    const ours = seen.rows.filter((r) => r.action.startsWith(`test.${TAG}_`)).map((r) => r.action);
    expect(ours.sort()).toEqual([`test.${TAG}_inside`, `test.${TAG}_manager`]);
    expect(seen.rows.every((r) => r.staffId === manager.userId || r.staffId === inside.userId)).toBe(true);
    expect(seen.staff.map((s) => s.id).sort()).toEqual([inside.userId, manager.userId].sort());

    // The owner sees everyone's; filters by action and staff.
    const all = await listAuditLog(owner, parseAuditFilters({ action: `test.${TAG}_wider` }));
    expect(all.rows.map((r) => r.staffId)).toEqual([wider.userId]);
    expect(all.total).toBe(1);
    expect(all.actions).toContain(`test.${TAG}_everywhere`);
    const byStaff = await listAuditLog(owner, parseAuditFilters({ staff: everywhere.userId }));
    expect(byStaff.rows.map((r) => r.action)).toEqual([`test.${TAG}_everywhere`]);
  });

  it("days are IST; the page is clamped; the CSV is the owner's only; finance can't read it", async () => {
    // Tomorrow in India (a UTC date would be today in India from 18:30 to midnight UTC).
    const tomorrow = todayIST(new Date(NOW.getTime() + DAY));
    const none = await listAuditLog(owner, parseAuditFilters({ action: `test.${TAG}_owner`, from: tomorrow }));
    expect(none.rows).toEqual([]);
    const until = await listAuditLog(owner, parseAuditFilters({ action: `test.${TAG}_owner`, to: tomorrow, page: "9" }));
    expect(until).toMatchObject({ total: 1, page: 1, pages: 1 });
    expect((await auditRowsForCsv(owner, parseAuditFilters({ action: `test.${TAG}_owner` }))).map((r) => r.staffId)).toEqual([owner.userId]);
    await rejects(auditRowsForCsv(manager, parseAuditFilters({})), "FORBIDDEN");
    await rejects(listAuditLog(finance, parseAuditFilters({})), "FORBIDDEN");
  });
});

describe("privacy requests", () => {
  it("logged by the owner only, for a customer or partner, due in 30 days", async () => {
    const id = await createPrivacyRequest(owner, customer.userId, { type: "export", channel: "phone", details: " Called " }, { now: NOW });
    const [row] = await db.select().from(privacyRequests).where(eq(privacyRequests.id, id));
    expect(row).toMatchObject({ type: "export", channel: "phone", details: "Called", status: "open", createdBy: owner.userId });
    expect(row!.dueAt.getTime()).toBe(NOW.getTime() + 30 * DAY);
    await rejects(createPrivacyRequest(manager, customer.userId, { type: "export", channel: "phone" }), "FORBIDDEN");
    await rejects(createPrivacyRequest(owner, manager.userId, { type: "export", channel: "phone" }), "NOT_FOUND");
    await rejects(createPrivacyRequest(owner, customer.userId, { type: "erase", channel: "phone" }), "VALIDATION");

    const listed = await listPrivacyRequests(owner, { status: "open", type: null });
    expect(listed.find((r) => r.id === id)).toMatchObject({ personName: `Kiran ${TAG}`, personRole: "customer" });
    expect((await openPrivacyRequestsOf(owner, customer.userId)).map((r) => r.id)).toEqual([id]);
    expect(await openPrivacyRequestsOf(manager, customer.userId)).toEqual([]);
    await rejects(listPrivacyRequests(manager, { status: "all", type: null }), "FORBIDDEN");

    // Done once; again is refused.
    await completePrivacyRequest(owner, id, "", { now: NOW });
    const done = await getPrivacyRequest(owner, id);
    expect(done).toMatchObject({ status: "done", resolution: "" });
    expect((await db.select({ by: privacyRequests.handledBy }).from(privacyRequests).where(eq(privacyRequests.id, id)))[0]?.by).toBe(owner.userId);
    expect(done.completedAt?.getTime()).toBe(NOW.getTime());
    await rejects(completePrivacyRequest(owner, id, ""), "REQUEST_CLOSED");
    await rejects(getPrivacyRequest(owner, uuidv7()), "NOT_FOUND");
    const audit = await db.select({ action: adminAuditLog.action }).from(adminAuditLog).where(and(eq(adminAuditLog.targetId, id)));
    expect(audit.map((a) => a.action).sort()).toEqual(["privacy.request_create", "privacy.request_done"]);
  });

  it("a correction needs what changed; a rejection needs the reason; a deletion is done only by deleting", async () => {
    const correct = await createPrivacyRequest(owner, customer.userId, { type: "correct", channel: "email" });
    await rejects(completePrivacyRequest(owner, correct, "  "), "VALIDATION");
    await completePrivacyRequest(owner, correct, "Name spelling fixed");
    expect((await getPrivacyRequest(owner, correct)).resolution).toBe("Name spelling fixed");

    const other = await createPrivacyRequest(owner, customer.userId, { type: "export", channel: "letter" });
    await rejects(rejectPrivacyRequest(owner, other, ""), "VALIDATION");
    await rejectPrivacyRequest(owner, other, "Couldn't verify the caller");
    expect(await getPrivacyRequest(owner, other)).toMatchObject({ status: "rejected", resolution: "Couldn't verify the caller" });
    await rejects(deleteForPrivacyRequest(owner, other, ""), "REQUEST_CLOSED");

    const exportOne = await createPrivacyRequest(owner, customer.userId, { type: "export", channel: "phone" });
    await rejects(deleteForPrivacyRequest(owner, exportOne, ""), "NOT_ALLOWED");
    const del = await createPrivacyRequest(owner, customer.userId, { type: "delete", channel: "phone" });
    await rejects(completePrivacyRequest(owner, del, "done"), "NOT_ALLOWED");
    await rejectPrivacyRequest(owner, exportOne, "Duplicate");
    await rejectPrivacyRequest(owner, del, "Duplicate");
  });

  it("deleting the account: blocked by an unfinished booking; then the soft delete and the request done together", async () => {
    const bookingId = await booking(busyCustomer, "pending");
    const id = await createPrivacyRequest(owner, busyCustomer.userId, { type: "delete", channel: "whatsapp" }, { now: NOW });
    await rejects(deleteForPrivacyRequest(owner, id, ""), "ACTIVE_BOOKING");
    expect((await getPrivacyRequest(owner, id)).status).toBe("open");
    // Due within 7 days (looked at 25 days later) → the dashboard counts it; the manager sees 0.
    expect(await countPrivacyDueSoon(owner, { now: new Date(NOW.getTime() + 25 * DAY) })).toBeGreaterThanOrEqual(1);
    expect(await countPrivacyDueSoon(manager)).toBe(0);

    await db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, bookingId));
    const { eraseOn } = await deleteForPrivacyRequest(owner, id, "Asked twice", { now: NOW });
    expect(eraseOn.getTime()).toBe(NOW.getTime() + 30 * DAY);
    const [person] = await db.select({ deletedAt: profiles.deletedAt }).from(profiles).where(eq(profiles.id, busyCustomer.userId));
    expect(person?.deletedAt?.getTime()).toBe(NOW.getTime());
    expect(await getPrivacyRequest(owner, id)).toMatchObject({ status: "done", resolution: "Asked twice", personDeletedAt: person!.deletedAt });
    const [audit] = await db.select({ payload: adminAuditLog.payload }).from(adminAuditLog).where(and(eq(adminAuditLog.action, "privacy.account_delete"), eq(adminAuditLog.targetId, busyCustomer.userId)));
    expect(audit?.payload).toEqual({ requestId: id, eraseOn: eraseOn.toISOString() });
  });
});

describe("integrations health", () => {
  it("records cron runs: ok is green, a failure red, a stopped job red within one cycle", async () => {
    await runCronJob("cms-publish", async () => 1);
    let health = await getIntegrationsHealth(owner);
    expect(health.cron.find((c) => c.job === "cms-publish")).toMatchObject({ state: "green", reason: "ok", run: { lastStatus: "ok", lastError: null } });

    await expect(runCronJob("cms-publish", async () => Promise.reject(new AppError("NOT_FOUND")))).rejects.toThrow();
    health = await getIntegrationsHealth(owner);
    expect(health.cron.find((c) => c.job === "cms-publish")).toMatchObject({ state: "red", reason: "failed", run: { lastError: "NOT_FOUND" } });

    await runCronJob("cms-publish", async () => 1);
    health = await getIntegrationsHealth(owner, { now: new Date(Date.now() + 8 * 60_000) });
    expect(health.cron.find((c) => c.job === "cms-publish")).toMatchObject({ state: "red", reason: "late" });
    expect(health.red).toBeGreaterThanOrEqual(1);
    expect(health.database.bytes).toBeGreaterThan(0);
  });

  it("counts maps errors per IST day; only settings.edit reads it", async () => {
    const day = new Date("2099-01-01T06:00:00Z");
    await countIntegrationError("maps", day);
    await countIntegrationError("maps", day);
    const health = await getIntegrationsHealth(owner, { now: day });
    expect(health.maps.errorsToday).toBe(2);
    await rejects(getIntegrationsHealth(manager), "FORBIDDEN");
    expect(await countRedIntegrations(manager)).toBe(0);
    expect(await countRedIntegrations(owner, { now: day })).toBeGreaterThanOrEqual(1);
  });
});
