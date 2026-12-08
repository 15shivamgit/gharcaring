import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { addresses, adminAuditLog, bookingOtps, bookings, payments, profiles } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { createAddress } from "@/lib/data/addresses";
import {
  findCallerByPhone,
  getCustomerForAdmin,
  listCustomerNotes,
  listCustomerPayments,
  listCustomersForAdmin,
  listCustomerTagsForAdmin,
} from "@/lib/data/admin-customers";
import { addCustomerNote, setCustomerBlocked, setCustomerTags } from "@/lib/services/customers";
import { revealCustomerPhone } from "@/lib/services/pii";
import { createBooking } from "@/lib/services/bookings";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T05 (09 §6.2): the customers list and profile data, tags, notes, block / unblock (and that a
// blocked customer can't book), the logged "Show number", and city scope.

const db = requireDb();
const users: string[] = [];
let seq = 30_000 + Math.floor(Math.random() * 9_000);
let acId: string;
let ravi: Actor & { phone: string; name: string };
let sita: Actor & { phone: string; name: string };
let owner: Actor;
let opsBegusarai: Actor;
let opsPatna: Actor;
let finance: Actor;
let editor: Actor;
/** A run-unique word in the test customers' names, so searches only see them. */
const marker = `Crm${Math.floor(Math.random() * 1e6)}`;

async function bookingFor(customerId: string, city: string, status: "pending" | "completed" | "cancelled", totalDuePaise: number) {
  const id = uuidv7();
  const code = `GC9938-${String(++seq).padStart(5, "0")}`;
  await db.insert(bookings).values({
    id,
    code,
    customerId,
    categoryId: acId,
    status,
    cancelledBy: status === "cancelled" ? "customer" : null,
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Main Road", landmark: null, city, pincode: "851101" },
    scheduledDate: "2033-04-01",
    timeSlot: "09_12",
    issueTags: [],
    inspectionFeePaise: 9900,
    totalDuePaise,
    createdBy: customerId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "1357" });
  return { id, code };
}

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

const lastAudit = async (adminId: string, action: string) =>
  (await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, adminId), eq(adminAuditLog.action, action))).orderBy(desc(adminAuditLog.id)).limit(1))[0];

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  const make = async (name: string) => {
    const u = await createTestUser("customer");
    await db.update(profiles).set({ fullName: name }).where(eq(profiles.id, u.userId));
    return { ...u, name };
  };
  ravi = await make(`Ravi ${marker} Kumar`);
  sita = await make(`Sita ${marker} Devi`);
  owner = await createTestUser("admin");
  opsBegusarai = await createTestStaff("ops_agent", ["Begusarai"]);
  opsPatna = await createTestStaff("ops_agent", ["Patna"]);
  finance = await createTestStaff("finance");
  editor = await createTestStaff("content_editor");
  users.push(...[ravi, sita, owner, opsBegusarai, opsPatna, finance, editor].map((u) => u.userId));

  // Ravi: Begusarai, 3 bookings (1 completed + paid 450, 1 cancelled by him), a review-free history.
  const done = await bookingFor(ravi.userId, "Begusarai", "completed", 45_000);
  await bookingFor(ravi.userId, "Begusarai", "cancelled", 0);
  await bookingFor(ravi.userId, "Begusarai", "pending", 9_900);
  await db.insert(payments).values([
    { id: uuidv7(), bookingId: done.id, amountPaise: 45_000, method: "cash", status: "captured", paidTo: "mechanic" },
    { id: uuidv7(), bookingId: done.id, amountPaise: 99_999, method: "razorpay", status: "failed", paidTo: "company" },
  ]);
  // Sita: no bookings, a saved address in Patna.
  await createAddress(sita, { label: "Home", line1: "Boring Road", area: "Boring Road", city: "Patna", pincode: "800001", lat: 25.61, lng: 85.13 });
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("list and profile", () => {
  it("search, figures, sorts and city scope", async () => {
    const all = await listCustomersForAdmin(owner, { q: marker });
    expect(all.total).toBe(2);
    const r = all.items.find((x) => x.id === ravi.userId)!;
    expect(r).toMatchObject({ bookings: 3, lifetimePaise: 45_000, ratingAvg: null, city: "Begusarai", tags: [], isBlocked: false });
    expect(r.lastBookingAt).toBeInstanceOf(Date);
    expect(all.items.find((x) => x.id === sita.userId)).toMatchObject({ bookings: 0, lifetimePaise: 0, city: "Patna", lastBookingAt: null });

    // By the last 4 digits, and by the full number with spaces.
    expect(ids((await listCustomersForAdmin(owner, { q: ravi.phone.slice(-4) })).items)).toContain(ravi.userId);
    expect(ids((await listCustomersForAdmin(owner, { q: `${ravi.phone.slice(3, 8)} ${ravi.phone.slice(8)}` })).items)).toEqual([ravi.userId]);
    expect((await listCustomersForAdmin(owner, { q: "%" })).total).toBe(0);

    // Sorts: most bookings / most value first.
    expect(ids((await listCustomersForAdmin(owner, { q: marker, sort: "bookings" })).items)).toEqual([ravi.userId, sita.userId]);
    expect(ids((await listCustomersForAdmin(owner, { q: marker, sort: "ltv", dir: "asc" })).items)).toEqual([sita.userId, ravi.userId]);
    expect(ids((await listCustomersForAdmin(owner, { q: marker, sort: "last_booking" })).items)).toEqual([ravi.userId, sita.userId]);
    expect((await listCustomersForAdmin(owner, { q: marker, pageSize: 1, page: 2 })).items).toHaveLength(1);

    // City scope: a booking or a saved address in the staff member's cities.
    expect(ids((await listCustomersForAdmin(opsBegusarai, { q: marker })).items)).toEqual([ravi.userId]);
    expect(ids((await listCustomersForAdmin(opsPatna, { q: marker })).items)).toEqual([sita.userId]);
    await rejects(getCustomerForAdmin(opsPatna, ravi.userId), "NOT_FOUND");
    await rejects(listCustomersForAdmin(editor, {}), "FORBIDDEN");
    await rejects(getCustomerForAdmin(owner, owner.userId), "NOT_FOUND"); // not a customer
  });

  it("profile overview, payments and addresses", async () => {
    const p = await getCustomerForAdmin(finance, ravi.userId);
    expect(p).toMatchObject({ bookings: 3, completed: 1, cancelledByThem: 1, ratings: 0, lifetimePaise: 45_000, preferredLocale: "en", blockedReason: null });
    const paid = await listCustomerPayments(finance, ravi.userId);
    expect(paid.map((x) => [x.amountPaise, x.method, x.status])).toEqual(
      expect.arrayContaining([
        [45_000, "cash", "captured"],
        [99_999, "razorpay", "failed"],
      ]),
    );
    expect(await listCustomerPayments(owner, sita.userId)).toEqual([]);
    const [address] = await db.select().from(addresses).where(eq(addresses.userId, sita.userId));
    expect(address?.city).toBe("Patna");
  });
});

describe("tags and notes", () => {
  it("tags: saved, listed, filtered, audited; bad input refused", async () => {
    expect(await setCustomerTags(opsBegusarai, ravi.userId, ["vip", "bulk-order", "vip"])).toEqual(["vip", "bulk-order"]);
    expect((await getCustomerForAdmin(owner, ravi.userId)).tags).toEqual(["vip", "bulk-order"]);
    expect(ids((await listCustomersForAdmin(owner, { q: marker, tag: "bulk-order" })).items)).toEqual([ravi.userId]);
    expect(await listCustomerTagsForAdmin(opsBegusarai)).toEqual(expect.arrayContaining(["vip", "bulk-order"]));
    expect(await listCustomerTagsForAdmin(opsPatna)).not.toContain("bulk-order");
    const audit = await lastAudit(opsBegusarai.userId, "customer.tags");
    expect(audit?.targetId).toBe(ravi.userId);
    expect(audit?.payload).toMatchObject({ before: [], after: ["vip", "bulk-order"] });

    await rejects(setCustomerTags(owner, ravi.userId, ["Has Space"]), "VALIDATION");
    await rejects(setCustomerTags(owner, ravi.userId, Array.from({ length: 11 }, (_, i) => `t${i}`)), "VALIDATION");
    await rejects(setCustomerTags(finance, ravi.userId, ["vip"]), "FORBIDDEN"); // finance has no customer.note
    await rejects(setCustomerTags(opsPatna, ravi.userId, ["vip"]), "NOT_FOUND");

    // Clearing stores NULL.
    await setCustomerTags(owner, ravi.userId, []);
    const [row] = await db.select({ tags: profiles.tags }).from(profiles).where(eq(profiles.id, ravi.userId));
    expect(row?.tags).toBeNull();
  });

  it("notes: newest first with the author, audited; empty or too long refused", async () => {
    await addCustomerNote(opsBegusarai, ravi.userId, "  Prefers evening visits  ");
    await addCustomerNote(owner, ravi.userId, "Asked for a GST invoice");
    const notes = await listCustomerNotes(finance, ravi.userId);
    expect(notes.map((n) => n.body)).toEqual(["Asked for a GST invoice", "Prefers evening visits"]);
    expect((await lastAudit(opsBegusarai.userId, "customer.note"))?.targetId).toBe(ravi.userId);
    await rejects(addCustomerNote(owner, ravi.userId, "   "), "VALIDATION");
    await rejects(addCustomerNote(owner, ravi.userId, "x".repeat(1001)), "VALIDATION");
    await rejects(addCustomerNote(finance, ravi.userId, "hello"), "FORBIDDEN");
  });
});

describe("show number", () => {
  it("returns the number and logs pii.reveal via the customer", async () => {
    expect(await revealCustomerPhone(opsBegusarai, ravi.userId)).toBe(ravi.phone);
    const audit = await lastAudit(opsBegusarai.userId, "pii.reveal");
    expect(audit?.targetId).toBe(ravi.userId);
    expect(audit?.payload).toMatchObject({ field: "phone", via: "customer" });
    await rejects(revealCustomerPhone(opsPatna, ravi.userId), "NOT_FOUND");
    await rejects(revealCustomerPhone(editor, ravi.userId), "FORBIDDEN");
  });
});

describe("block / unblock", () => {
  it("needs customer.block and a reason; a blocked customer can't book in the app or by phone", async () => {
    await rejects(setCustomerBlocked(opsBegusarai, sita.userId, true, "Abusive calls"), "FORBIDDEN"); // ops agent: no customer.block
    await rejects(setCustomerBlocked(owner, sita.userId, true, "bad"), "VALIDATION");

    await setCustomerBlocked(owner, sita.userId, true, "  Abusive to technicians  ");
    const p = await getCustomerForAdmin(owner, sita.userId);
    expect(p).toMatchObject({ isBlocked: true, blockedReason: "Abusive to technicians" });
    expect(p.blockedAt).toBeInstanceOf(Date);
    expect((await lastAudit(owner.userId, "customer.block"))?.payload).toMatchObject({ reason: "Abusive to technicians" });
    expect(ids((await listCustomersForAdmin(owner, { q: marker, status: "blocked" })).items)).toEqual([sita.userId]);
    expect(ids((await listCustomersForAdmin(owner, { q: marker, status: "active" })).items)).toEqual([ravi.userId]);

    // The app refuses…
    const [address] = await db.select().from(addresses).where(eq(addresses.userId, sita.userId));
    const now = new Date(Date.UTC(2034, 0, 10, 3, 0));
    await rejects(
      createBooking(sita, { categoryId: acId, addressId: address!.id, scheduledDate: "2034-01-10", timeSlot: "15_18", issueTags: ["Not cooling"] }, { now }),
      "CUSTOMER_BLOCKED",
    );
    // …and so does a phone booking, and the caller lookup says so.
    const caller = await findCallerByPhone(owner, sita.phone);
    expect(caller).toMatchObject({ blocked: true, bookable: false });
    await rejects(
      adminCreateBooking(
        owner,
        { phone: sita.phone, verbalConsent: true, addressId: address!.id, source: "phone", categoryId: acId, scheduledDate: "2034-01-10", timeSlot: "15_18", issueTags: ["Not cooling"] },
        { now },
      ),
      "CUSTOMER_BLOCKED",
    );
    expect((await db.select().from(bookings).where(eq(bookings.customerId, sita.userId))).length).toBe(0);

    // Blocking again changes nothing; unblocking needs a reason too and clears the fields.
    await setCustomerBlocked(owner, sita.userId, true, "Again, same thing");
    await rejects(setCustomerBlocked(owner, sita.userId, false, ""), "VALIDATION");
    await setCustomerBlocked(owner, sita.userId, false, "Spoke to them, sorted");
    expect(await getCustomerForAdmin(owner, sita.userId)).toMatchObject({ isBlocked: false, blockedReason: null, blockedAt: null, blockedByName: null });
    expect((await lastAudit(owner.userId, "customer.unblock"))?.payload).toMatchObject({ reason: "Spoke to them, sorted" });
    expect(await findCallerByPhone(owner, sita.phone)).toMatchObject({ blocked: false, bookable: true });
  });
});
