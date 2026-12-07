import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { appSettings, bookingOtps, bookings, mechanics, notifications, rolePermissions } from "@/lib/db/schema";
import { staffRoles } from "@/lib/db/schema/enums";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import type { Actor } from "@/lib/auth/actor";
import { loadStaffAccess } from "@/lib/data/staff";
import { getBookingForAdmin, listBookingCitiesForAdmin, listBookingsForAdmin } from "@/lib/data/bookings";
import { getPartnerForAdmin, listPartnersForAdmin } from "@/lib/data/mechanics";
import { getSettingsForAdmin, setSetting } from "@/lib/data/settings";
import { getAdminDashboard } from "@/lib/data/admin-dashboard";
import { listAllCategories, updateCategory } from "@/lib/data/catalog";
import { listStoresForAdmin } from "@/lib/data/stores";
import { cancelBooking } from "@/lib/services/bookings";
import { addBookingNote, adminAssign } from "@/lib/services/admin-bookings";
import { reviewMechanic } from "@/lib/services/mechanics";
import { saveSettings } from "@/lib/services/settings";
import { notifyBookingEvent } from "@/lib/services/notify";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T01 (ADR-021, 09 §2): what each staff role may do, and only in its cities.

const db = requireDb();
const users: string[] = [];
const DAY = addDays(todayIST(), 1);
let seq = 70_000 + Math.floor(Math.random() * 9_000);

let acId: string;
let fee: number;
let customer: Actor;
let owner: Actor;
let opsBegusarai: Actor;
let opsAll: Actor;
let editor: Actor;
let finance: Actor;
let field: Actor;
let inactive: Actor;
let begusaraiBooking: string;
let patnaBooking: string;
let patnaPartner: Actor;
let begusaraiPartner: Actor;

async function bookingIn(city: string) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `GC9913-${String(++seq).padStart(5, "0")}`,
    customerId: customer.userId,
    categoryId: acId,
    status: "pending",
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Main Road", landmark: null, city, pincode: "851101" },
    scheduledDate: DAY,
    timeSlot: "12_15",
    issueTags: [],
    inspectionFeePaise: fee,
    totalDuePaise: fee,
    createdBy: customer.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "1357" });
  return id;
}

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  customer = await createTestUser("customer");
  owner = await createTestUser("admin");
  opsBegusarai = await createTestStaff("ops_agent", ["Begusarai"]);
  opsAll = await createTestStaff("ops_agent");
  editor = await createTestStaff("content_editor");
  finance = await createTestStaff("finance");
  field = await createTestStaff("field_agent", ["Begusarai"]);
  inactive = await createTestStaff("super_admin", [], { active: false });
  patnaPartner = await createTestMechanic("pending_review", [acId]);
  begusaraiPartner = await createTestMechanic("pending_review", [acId]);
  await db.update(mechanics).set({ baseCity: "Patna" }).where(eq(mechanics.id, patnaPartner.userId));
  await db.update(mechanics).set({ baseCity: "Begusarai" }).where(eq(mechanics.id, begusaraiPartner.userId));
  users.push(...[customer, owner, opsBegusarai, opsAll, editor, finance, field, inactive, patnaPartner, begusaraiPartner].map((u) => u.userId));
  begusaraiBooking = await bookingIn("Begusarai");
  patnaBooking = await bookingIn("Patna");
});

afterAll(async () => {
  await db.delete(appSettings).where(eq(appSettings.key, "field_can_approve"));
  await deleteTestUsers(users);
  await closeDb();
});

describe("the matrix in MySQL", () => {
  it("role_permissions holds exactly the code matrix (migration 0021)", async () => {
    const rows = await db.select().from(rolePermissions);
    for (const role of staffRoles) {
      const inDb = rows.filter((r) => r.staffRole === role).map((r) => r.permission);
      expect(inDb.sort()).toEqual([...ROLE_PERMISSIONS[role]].sort());
    }
  });

  it("the session's staff access: role, cities and the role's permissions; none when inactive or missing", async () => {
    expect(await loadStaffAccess(opsBegusarai.userId)).toEqual({ role: "ops_agent", cities: ["Begusarai"], permissions: expect.arrayContaining([...ROLE_PERMISSIONS.ops_agent]) });
    expect(await loadStaffAccess(inactive.userId)).toBeNull();
    expect(await loadStaffAccess(customer.userId)).toBeNull();
  });
});

describe("an ops agent for Begusarai (the 'done when')", () => {
  it("sees Begusarai bookings, never Patna's — in the list, the cities filter, the detail and the dashboard", async () => {
    const { items } = await listBookingsForAdmin(opsBegusarai, { pageSize: 200 });
    expect(items.every((b) => b.city === "Begusarai")).toBe(true);
    expect(items.map((b) => b.id)).toContain(begusaraiBooking);
    expect((await listBookingsForAdmin(opsBegusarai, { city: "Patna" })).total).toBe(0);
    expect(await listBookingCitiesForAdmin(opsBegusarai)).toEqual(["Begusarai"]);
    expect((await getBookingForAdmin(opsBegusarai, begusaraiBooking)).id).toBe(begusaraiBooking);
    await rejects(getBookingForAdmin(opsBegusarai, patnaBooking), "NOT_FOUND");
    const board = await getAdminDashboard(opsBegusarai);
    expect(board.stalePending.every((b) => b.city === "Begusarai")).toBe(true);
    // Staff for every city see both.
    expect((await getBookingForAdmin(opsAll, patnaBooking)).id).toBe(patnaBooking);
    // The bookings list's service filter reads every category (the page broke without it).
    expect((await listAllCategories(opsBegusarai)).some((c) => c.id === acId)).toBe(true);
  });

  it("can't touch a Patna booking: cancel, assign, notes answer 'not found'", async () => {
    await rejects(cancelBooking(opsBegusarai, patnaBooking, "Customer asked"), "NOT_FOUND");
    await rejects(adminAssign(opsBegusarai, patnaBooking, { mechanicId: begusaraiPartner.userId, overrideReason: "test" }), "NOT_FOUND");
    await rejects(addBookingNote(opsBegusarai, patnaBooking, "hello"), "NOT_FOUND");
    await addBookingNote(opsBegusarai, begusaraiBooking, "Called the customer");
  });

  it("can't edit prices, settings, stores or approve partners", async () => {
    await rejects(updateCategory(opsBegusarai, acId, { inspectionFeePaise: 100 }), "FORBIDDEN");
    await rejects(saveSettings(opsBegusarai, { warranty_days: { from: 30, to: 31 } }), "FORBIDDEN");
    await rejects(getSettingsForAdmin(opsBegusarai), "FORBIDDEN");
    await rejects(listStoresForAdmin(opsBegusarai), "FORBIDDEN");
    await rejects(reviewMechanic(opsBegusarai, begusaraiPartner.userId, { approve: true }), "FORBIDDEN");
  });

  it("partners: only their city's (and those with no city yet)", async () => {
    const { items } = await listPartnersForAdmin(opsBegusarai, { status: "pending_review", pageSize: 100 });
    const ids = items.map((p) => p.id);
    expect(ids).toContain(begusaraiPartner.userId);
    expect(ids).not.toContain(patnaPartner.userId);
    expect(items.every((p) => p.baseCity === "Begusarai" || p.baseCity === null)).toBe(true);
    await rejects(getPartnerForAdmin(opsBegusarai, patnaPartner.userId), "NOT_FOUND");
  });
});

describe("other roles", () => {
  it("a content editor: no bookings, partners or settings", async () => {
    await rejects(listBookingsForAdmin(editor), "FORBIDDEN");
    await rejects(getBookingForAdmin(editor, begusaraiBooking), "FORBIDDEN");
    await rejects(listPartnersForAdmin(editor, { status: "approved" }), "FORBIDDEN");
    await rejects(getSettingsForAdmin(editor), "FORBIDDEN");
    await rejects(getAdminDashboard(editor), "FORBIDDEN");
    await rejects(listAllCategories(editor), "FORBIDDEN");
  });

  it("finance: reads any booking, can't cancel or assign", async () => {
    expect((await getBookingForAdmin(finance, patnaBooking)).id).toBe(patnaBooking);
    await rejects(cancelBooking(finance, patnaBooking, "No"), "FORBIDDEN");
    await rejects(addBookingNote(finance, patnaBooking, "x"), "FORBIDDEN");
  });

  it("a deactivated staff member (no staff access) can do nothing", async () => {
    const off: Actor = { userId: inactive.userId, role: "admin", staff: await loadStaffAccess(inactive.userId) };
    await rejects(listBookingsForAdmin(off), "FORBIDDEN");
    await rejects(getSettingsForAdmin(off), "FORBIDDEN");
    await rejects(cancelBooking(off, begusaraiBooking, "No"), "FORBIDDEN");
  });

  it("a field agent approves only while field_can_approve is on, only in their cities, and never rejects", async () => {
    await rejects(reviewMechanic(field, begusaraiPartner.userId, { approve: true }), "FORBIDDEN");
    await setSetting(owner, "field_can_approve", true);
    await rejects(reviewMechanic(field, patnaPartner.userId, { approve: true }), "NOT_FOUND");
    await rejects(reviewMechanic(field, begusaraiPartner.userId, { approve: false, reason: "Photo is blurred" }), "FORBIDDEN");
    expect(await reviewMechanic(field, begusaraiPartner.userId, { approve: true })).toBe("approved");
    await setSetting(owner, "field_can_approve", false);
  });
});

describe("staff alerts", () => {
  it("'needs staff' for a Patna booking reaches staff for Patna or every city — not Begusarai's, not a content editor", async () => {
    await db.transaction((tx) => notifyBookingEvent(tx, { bookingId: patnaBooking, event: "unassigned_alert", actor: "system", payload: { reason: "exhausted" } }));
    const told = (await db.select({ userId: notifications.userId }).from(notifications).where(and(eq(notifications.bookingId, patnaBooking), inArray(notifications.userId, users)))).map(
      (r) => r.userId,
    );
    expect(told).toEqual(expect.arrayContaining([owner.userId, opsAll.userId, finance.userId]));
    for (const not of [opsBegusarai, editor, field, inactive]) expect(told).not.toContain(not.userId);
  });
});
