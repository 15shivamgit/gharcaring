import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookingOtps, bookings, mechanics, profiles } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { maskPhone } from "@/lib/auth/phone";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { listBookingsForAdmin, listBookingsForExport } from "@/lib/data/bookings";
import { adminSearch } from "@/lib/data/admin-search";
import { exportBookings } from "@/lib/export/bookings";
import { revealBookingCustomerPhone } from "@/lib/services/pii";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T02 (09 §5, §6.7c, §2 PII): the palette search, table sorting and customer filter, the bookings
// export (permission, masking, audit) and the logged "Show number".

const db = requireDb();
const users: string[] = [];
let seq = 80_000 + Math.floor(Math.random() * 9_000);
let acId: string;
let customer: Actor & { phone: string };
let owner: Actor;
let opsBegusarai: Actor;
let finance: Actor;
let editor: Actor;
let partner: Actor & { phone: string };
let early: { id: string; code: string };
let late: { id: string; code: string };
let patna: { id: string; code: string };

async function bookingIn(city: string, day: string, slot: "09_12" | "15_18", totalDuePaise: number) {
  const id = uuidv7();
  const code = `GC9914-${String(++seq).padStart(5, "0")}`;
  await db.insert(bookings).values({
    id,
    code,
    customerId: customer.userId,
    categoryId: acId,
    status: "pending",
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Main Road", landmark: null, city, pincode: "851101" },
    scheduledDate: day,
    timeSlot: slot,
    issueTags: [],
    inspectionFeePaise: 9900,
    totalDuePaise,
    createdBy: customer.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "1357" });
  return { id, code };
}

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

const lastAudit = async (adminId: string, action: string) =>
  (await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, adminId), eq(adminAuditLog.action, action))).orderBy(desc(adminAuditLog.id)).limit(1))[0];

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  customer = await createTestUser("customer");
  await db.update(profiles).set({ fullName: "Kitty Kumari Testcase" }).where(eq(profiles.id, customer.userId));
  owner = await createTestUser("admin");
  opsBegusarai = await createTestStaff("ops_agent", ["Begusarai"]);
  finance = await createTestStaff("finance");
  editor = await createTestStaff("content_editor");
  partner = await createTestMechanic("approved", [acId]);
  await db.update(profiles).set({ fullName: "Partner Testcase Patna" }).where(eq(profiles.id, partner.userId));
  await db.update(mechanics).set({ baseCity: "Patna" }).where(eq(mechanics.id, partner.userId));
  users.push(...[customer, owner, opsBegusarai, finance, editor, partner].map((u) => u.userId));
  const day = addDays(todayIST(), 2);
  late = await bookingIn("Begusarai", addDays(day, 1), "09_12", 5_000);
  early = await bookingIn("Begusarai", day, "15_18", 90_000);
  patna = await bookingIn("Patna", day, "09_12", 20_000);
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("bookings table: sort and customer filter", () => {
  it("customer filter shows only their bookings; sorts by visit time and amount, both ways", async () => {
    const ids = async (sort?: "newest" | "when" | "amount", dir?: "asc" | "desc") =>
      (await listBookingsForAdmin(owner, { customerId: customer.userId, sort, dir })).items.map((b) => b.id);
    expect(await ids()).toEqual([patna.id, early.id, late.id]); // newest first
    expect(await ids("newest", "asc")).toEqual([late.id, early.id, patna.id]);
    expect(await ids("when", "asc")).toEqual([patna.id, early.id, late.id]); // same day: 09–12 before 15–18
    expect(await ids("when", "desc")).toEqual([late.id, early.id, patna.id]);
    expect(await ids("amount", "desc")).toEqual([early.id, patna.id, late.id]);
    // A malformed customer id is ignored (not "matches nothing"); the other filters still apply.
    expect((await listBookingsForAdmin(owner, { customerId: "not-a-uuid", q: patna.code })).items.map((b) => b.id)).toEqual([patna.id]);
    // City scope still applies.
    expect((await listBookingsForAdmin(opsBegusarai, { customerId: customer.userId })).items.map((b) => b.id)).toEqual([early.id, late.id]);
  });
});

describe("command palette search", () => {
  it("a booking by code; a customer by the last 4 digits (masked for an ops agent); a partner by name", async () => {
    const last4 = customer.phone.slice(-4);
    const forOwner = await adminSearch(owner, early.code.slice(-5));
    expect(forOwner.bookings.map((b) => b.code)).toContain(early.code);
    const byDigits = await adminSearch(owner, last4);
    expect(byDigits.customers.find((c) => c.id === customer.userId)?.phone).toBe(customer.phone);
    expect((await adminSearch(owner, customer.phone)).customers.map((c) => c.id)).toContain(customer.userId);
    expect((await adminSearch(owner, "Kitty Kumari")).customers.map((c) => c.id)).toEqual([customer.userId]);
    expect((await adminSearch(owner, "Partner Testcase")).partners).toEqual([
      { id: partner.userId, name: "Partner Testcase Patna", phone: partner.phone, city: "Patna", status: "approved" },
    ]);

    const forOps = await adminSearch(opsBegusarai, last4);
    expect(forOps.customers.find((c) => c.id === customer.userId)?.phone).toBe(maskPhone(customer.phone));
  });

  it("follows the city scope and the permissions; short or odd queries find nothing", async () => {
    expect((await adminSearch(opsBegusarai, patna.code)).bookings).toEqual([]);
    expect((await adminSearch(opsBegusarai, "Partner Testcase")).partners).toEqual([]);
    expect(await adminSearch(editor, "Kitty")).toEqual({ bookings: [], customers: [], partners: [] });
    expect(await adminSearch(owner, "a")).toEqual({ bookings: [], customers: [], partners: [] });
    // LIKE wildcards are searched for literally.
    expect((await adminSearch(owner, "%%")).customers).toEqual([]);
    expect((await adminSearch(owner, "12")).bookings).toEqual([]);
    // A city-scoped agent only finds customers with a booking in their cities.
    const stranger = await createTestUser("customer");
    users.push(stranger.userId);
    expect((await adminSearch(opsBegusarai, stranger.phone)).customers).toEqual([]);
    expect((await adminSearch(owner, stranger.phone)).customers.map((c) => c.id)).toEqual([stranger.userId]);
  });
});

describe("bookings export", () => {
  it("needs booking.export: not the desk, yes for finance", async () => {
    await rejects(listBookingsForExport(opsBegusarai, {}, 10), "FORBIDDEN");
    await rejects(exportBookings(editor, {}), "FORBIDDEN");
    expect((await listBookingsForExport(finance, { customerId: customer.userId }, 10)).length).toBe(3);
  });

  it("the on-screen filters, full phones for finance, and an audit row", async () => {
    const result = await exportBookings(finance, { customerId: customer.userId, city: "Begusarai", sort: "amount", dir: "asc", page: 3, pageSize: 1 });
    expect(result.rows).toBe(2);
    expect(result.capped).toBe(false);
    expect(result.filename).toMatch(/^gharcare-bookings-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = result.csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("code,created_ist,scheduled_date,time_slot,status,service,city,customer_name,customer_phone,technician,source,amount_inr,plan_receipt");
    expect(lines.slice(1).map((l) => l.split(",")[0])).toEqual([late.code, early.code]);
    expect(lines[1]).toContain(`,'${customer.phone},`); // a leading + is guarded against formulas
    expect(lines[1]).toMatch(/,50.00,$/); // no plan: plan_receipt empty

    const audit = await lastAudit(finance.userId, "booking.export");
    expect(audit?.targetTable).toBe("bookings");
    expect(audit?.payload).toMatchObject({ rows: 2, capped: false, filters: { customerId: customer.userId, city: "Begusarai", sort: "amount", dir: "asc" } });
    expect((audit?.payload as { filters: Record<string, unknown> }).filters).not.toHaveProperty("page");
  });
});

describe("Show number (pii.reveal)", () => {
  it("returns the number and logs who saw whose number", async () => {
    expect(await revealBookingCustomerPhone(opsBegusarai, early.id)).toBe(customer.phone);
    const audit = await lastAudit(opsBegusarai.userId, "pii.reveal");
    expect(audit).toMatchObject({ targetTable: "profiles", targetId: customer.userId, payload: { field: "phone", bookingId: early.id } });
  });

  it("another city's booking is 'not found'; no booking.view is refused", async () => {
    await rejects(revealBookingCustomerPhone(opsBegusarai, patna.id), "NOT_FOUND");
    await rejects(revealBookingCustomerPhone(opsBegusarai, "missing"), "NOT_FOUND");
    await rejects(revealBookingCustomerPhone(editor, early.id), "FORBIDDEN");
  });
});
