import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, bookingEvents, bookings } from "@/lib/db/schema";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import {
  getBookingForAdmin,
  getBookingForCustomer,
  getBookingStatus,
  listAssignableMechanics,
  listBookingsForAdmin,
} from "@/lib/data/bookings";
import { cancelBooking, createBooking } from "@/lib/services/bookings";
import { addBookingNote, adminAssign, adminUnassign } from "@/lib/services/admin-bookings";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P2-T10: adminAssign / adminUnassign / addBookingNote + the staff bookings list and mechanic picker.

const db = requireDb();
const created: string[] = [];
let admin: Actor;
let customer: Actor & { phone: string; addressId: string };
let acId: string;
let fridgeId: string;
let acMechanic: Actor; // approved, AC skill
let acMechanic2: Actor; // approved, AC skill
let fridgeMechanic: Actor; // approved, fridge only
let pendingMechanic: Actor; // not approved

let dayOffset = 0;
/** Each booking gets its own future day (and clock), so the 5-per-day limit never bites. */
async function book(categoryId = acId, slot: "09_12" | "15_18" = "15_18") {
  const day = new Date(Date.UTC(2031, 3, 1 + dayOffset++, 3, 0));
  const date = day.toISOString().slice(0, 10);
  const b = await createBooking(
    customer,
    { categoryId, addressId: customer.addressId, scheduledDate: date, timeSlot: slot, issueTags: ["Not cooling"] },
    { now: day },
  );
  return { id: b.id, code: b.code, date };
}

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

const row = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
const eventsOf = (id: string) => db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, id)).orderBy(bookingEvents.id);
const auditOf = (id: string) => db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id)).orderBy(adminAuditLog.id);

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  fridgeId = (await getActiveCategoryBySlug("fridge-repair"))!.id;
  admin = await createTestUser("admin");
  const c = await createTestUser("customer");
  acMechanic = await createTestMechanic("approved", [acId]);
  acMechanic2 = await createTestMechanic("approved", [acId]);
  fridgeMechanic = await createTestMechanic("approved", [fridgeId]);
  pendingMechanic = await createTestMechanic("pending_review", [acId]);
  created.push(admin.userId, c.userId, acMechanic.userId, acMechanic2.userId, fridgeMechanic.userId, pendingMechanic.userId);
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
  await deleteTestUsers(created);
  await closeDb();
});

describe("adminAssign", () => {
  it("staff only", async () => {
    const b = await book();
    await rejects(adminAssign(customer, b.id, { mechanicId: acMechanic.userId }), "FORBIDDEN");
    await rejects(adminAssign(acMechanic, b.id, { mechanicId: acMechanic.userId }), "FORBIDDEN");
  });

  it("pending → assigned: event, audit, and the customer's polled status moves", async () => {
    const b = await book();
    const before = await getBookingStatus(customer, b.id);
    await new Promise((r) => setTimeout(r, 5));
    const result = await adminAssign(admin, b.id, { mechanicId: acMechanic.userId });
    expect(result).toEqual({ id: b.id, status: "assigned", mechanicId: acMechanic.userId, changed: true });

    const r = await row(b.id);
    expect(r).toMatchObject({ status: "assigned", mechanicId: acMechanic.userId });
    expect(r.assignedAt).toBeInstanceOf(Date);
    expect((await eventsOf(b.id)).at(-1)).toMatchObject({
      event: "assigned",
      actorType: "admin",
      actorId: admin.userId,
      fromStatus: "pending",
      toStatus: "assigned",
      payload: { mechanicId: acMechanic.userId, previousMechanicId: null, overrideReason: null },
    });
    expect((await auditOf(b.id)).at(-1)).toMatchObject({ adminId: admin.userId, action: "booking.assign", targetTable: "bookings" });

    const after = await getBookingStatus(customer, b.id);
    expect(after.status).toBe("assigned");
    expect(after.updatedAt > before.updatedAt).toBe(true);
    expect((await getBookingForCustomer(customer, b.id)).mechanic?.id).toBe(acMechanic.userId);
  });

  it("checks approval, skill and the slot; a reason overrides skill and slot only", async () => {
    const b = await book();
    await rejects(adminAssign(admin, b.id, { mechanicId: pendingMechanic.userId }), "MECHANIC_NOT_APPROVED");
    await rejects(adminAssign(admin, b.id, { mechanicId: pendingMechanic.userId, overrideReason: "urgent" }), "MECHANIC_NOT_APPROVED");
    await rejects(adminAssign(admin, b.id, { mechanicId: fridgeMechanic.userId }), "MECHANIC_NO_SKILL");
    await rejects(adminAssign(admin, b.id, { mechanicId: customer.userId }), "NOT_FOUND");

    await adminAssign(admin, b.id, { mechanicId: fridgeMechanic.userId, overrideReason: "  Also fixes ACs,  owner confirmed " });
    expect((await eventsOf(b.id)).at(-1)!.payload).toMatchObject({ overrideReason: "Also fixes ACs, owner confirmed" });

    // Same date + slot as b, so fridgeMechanic is busy now.
    const other = await createBooking(
      customer,
      { categoryId: fridgeId, addressId: customer.addressId, scheduledDate: b.date, timeSlot: "15_18", issueTags: [], issueNote: "Fridge noise" },
      { now: new Date(`${b.date}T03:30:00Z`) },
    );
    await rejects(adminAssign(admin, other.id, { mechanicId: fridgeMechanic.userId }), "MECHANIC_BUSY");
    await adminAssign(admin, other.id, { mechanicId: fridgeMechanic.userId, overrideReason: "Both jobs in the same lane" });
    expect((await row(other.id)).mechanicId).toBe(fridgeMechanic.userId);
  });

  it("reassign swaps the mechanic; assigning the same one again changes nothing", async () => {
    const b = await book();
    await adminAssign(admin, b.id, { mechanicId: acMechanic.userId });
    const again = await adminAssign(admin, b.id, { mechanicId: acMechanic.userId });
    expect(again.changed).toBe(false);
    const count = (await eventsOf(b.id)).length;

    await adminAssign(admin, b.id, { mechanicId: acMechanic2.userId });
    const events = await eventsOf(b.id);
    expect(events).toHaveLength(count + 1);
    expect(events.at(-1)).toMatchObject({
      event: "reassigned",
      fromStatus: "assigned",
      toStatus: "assigned",
      payload: { mechanicId: acMechanic2.userId, previousMechanicId: acMechanic.userId },
    });
    expect((await auditOf(b.id)).at(-1)!.action).toBe("booking.reassign");
  });

  it("not once the technician is on the way, nor on a final booking", async () => {
    const onTheWay = await book();
    await db.update(bookings).set({ status: "on_the_way", mechanicId: acMechanic.userId }).where(eq(bookings.id, onTheWay.id));
    await rejects(adminAssign(admin, onTheWay.id, { mechanicId: acMechanic2.userId }), "NOT_ALLOWED");

    const cancelled = await book();
    await cancelBooking(customer, cancelled.id, null);
    await rejects(adminAssign(admin, cancelled.id, { mechanicId: acMechanic.userId }), "INVALID_TRANSITION");
  });
});

describe("adminUnassign", () => {
  it("assigned → pending; the customer's timeline shows the search again", async () => {
    const b = await book();
    await adminAssign(admin, b.id, { mechanicId: acMechanic.userId });
    await adminUnassign(admin, b.id, "Technician fell ill");
    expect(await row(b.id)).toMatchObject({ status: "pending", mechanicId: null, assignedAt: null });
    // Back to the search: auto-dispatch runs a round right after (P4-T07), logged after it.
    const log = await eventsOf(b.id);
    expect(log.at(-1)?.event).toMatch(/^(offer_sent|dispatch_no_candidates)$/);
    expect(log.findLast((e) => e.event === "unassigned")).toMatchObject({
      event: "unassigned",
      fromStatus: "assigned",
      toStatus: "pending",
      payload: { previousMechanicId: acMechanic.userId, reason: "Technician fell ill" },
    });
    expect((await auditOf(b.id)).at(-1)!.action).toBe("booking.unassign");
    const detail = await getBookingForCustomer(customer, b.id);
    expect(detail.mechanic).toBeNull();
    expect(detail.events.at(-1)).toMatchObject({ event: "unassigned", toStatus: "pending" });
  });

  it("only from assigned; staff only", async () => {
    const b = await book();
    await rejects(adminUnassign(admin, b.id), "NOT_ALLOWED");
    await rejects(adminUnassign(customer, b.id), "FORBIDDEN");
  });
});

describe("addBookingNote", () => {
  it("internal note: staff see it with the text, the customer never does", async () => {
    const b = await book();
    await addBookingNote(admin, b.id, "  Called customer, gate code 4521 ");
    const adminView = await getBookingForAdmin(admin, b.id);
    const note = adminView.events.find((e) => e.event === "note");
    expect(note).toMatchObject({ actorId: admin.userId, payload: { text: "Called customer, gate code 4521" } });
    expect(adminView.names[admin.userId]).toBeDefined();
    expect((await getBookingForCustomer(customer, b.id)).events.map((e) => e.event)).not.toContain("note");
    expect((await auditOf(b.id)).at(-1)).toMatchObject({ action: "booking.note", payload: { length: 31 } });
  });

  it("rejects empty or too long notes, and non-staff", async () => {
    const b = await book();
    await rejects(addBookingNote(admin, b.id, "   "), "VALIDATION");
    await rejects(addBookingNote(admin, b.id, "x".repeat(1001)), "VALIDATION");
    await rejects(addBookingNote(customer, b.id, "hi"), "FORBIDDEN");
  });
});

describe("listBookingsForAdmin", () => {
  it("filters by service, date range, code part and customer phone, with a total", async () => {
    const fridge = await book(fridgeId);
    const mine = { categoryId: fridgeId, dateFrom: fridge.date, dateTo: fridge.date };
    expect((await listBookingsForAdmin(admin, mine)).items.map((b) => b.id)).toEqual([fridge.id]);
    expect((await listBookingsForAdmin(admin, { ...mine, categoryId: acId })).total).toBe(0);

    const byCode = await listBookingsForAdmin(admin, { q: fridge.code.slice(-5) });
    expect(byCode.items.map((b) => b.id)).toContain(fridge.id);
    expect((await listBookingsForAdmin(admin, { q: fridge.code.toLowerCase() })).items.map((b) => b.id)).toEqual([fridge.id]);

    const byPhone = await listBookingsForAdmin(admin, { q: customer.phone.slice(3), pageSize: 200 });
    expect(byPhone.total).toBe(dayOffset + 1); // every booking in this file is this customer's (+1 clash booking)
    expect(byPhone.items.every((b) => b.customerId === customer.userId)).toBe(true);
    expect((await listBookingsForAdmin(admin, { q: "' OR 1=1 --" })).total).toBe(0);
  });

  it("pages with a stable total; shows the mechanic's name", async () => {
    const all = await listBookingsForAdmin(admin, { q: customer.phone, pageSize: 3 });
    const page2 = await listBookingsForAdmin(admin, { q: customer.phone, pageSize: 3, page: 2 });
    expect(page2.total).toBe(all.total);
    expect(page2.items.map((b) => b.id)).not.toContain(all.items[0]!.id);
    const assigned = (await listBookingsForAdmin(admin, { q: customer.phone, status: "assigned", pageSize: 200 })).items;
    expect(assigned.length).toBeGreaterThan(0);
    expect(assigned.every((b) => b.mechanicId && "mechanicName" in b)).toBe(true);
  });
});

describe("listAssignableMechanics", () => {
  it("approved only, flagged for skill and slot, skilled + free first", async () => {
    const b = await book();
    await adminAssign(admin, b.id, { mechanicId: acMechanic2.userId });
    const other = await createBooking(
      customer,
      { categoryId: acId, addressId: customer.addressId, scheduledDate: b.date, timeSlot: "15_18", issueTags: ["Noise"] },
      { now: new Date(`${b.date}T03:30:00Z`) },
    );
    const list = await listAssignableMechanics(admin, other.id);
    const mine = list.filter((m) => [acMechanic, acMechanic2, fridgeMechanic, pendingMechanic].some((x) => x.userId === m.id));
    expect(mine.map((m) => [m.id, m.hasSkill, m.busy])).toEqual([
      [acMechanic.userId, true, false],
      [acMechanic2.userId, true, true],
      [fridgeMechanic.userId, false, false],
    ]);
    await rejects(listAssignableMechanics(customer, other.id), "FORBIDDEN");
  });
});
