import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookings, complaintEvents, complaints, files, notifications } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import {
  complaintForBooking,
  countComplaintsFor,
  countOpenComplaints,
  getComplaintForAdmin,
  getOwnComplaint,
  listComplaintsForAdmin,
} from "@/lib/data/complaints";
import { getFileForRead } from "@/lib/data/files";
import { getPartnerPerformance } from "@/lib/data/mechanic-performance";
import { addComplaintNote, moveComplaint, raiseComplaint } from "@/lib/services/complaints";
import { anonymiseDeletedUsers, deleteOwnAccount } from "@/lib/services/account-deletion";
import { exportUserData } from "@/lib/export/user-data";
import { readStoredFile } from "@/lib/files/storage";
import { COMPLAINT_WINDOW_MS } from "@/lib/complaints/rules";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P8-T03 (06 §15): a customer reports a problem with a completed visit (7 days, one per booking,
// up to 3 photos); staff in the booking's city start, note, resolve and reopen it; the technician
// never sees it; counts, the complaint rate, erasure and the data export.

const db = requireDb();
const users: string[] = [];
const SECRET = process.env.BETTER_AUTH_SECRET!;
let seq = 54_000 + Math.floor(Math.random() * 9_000);
let acId: string;
let owner: Actor;
let opsPatna: Actor;
let opsGaya: Actor;
let finance: Actor;
let customer: Actor;
let other: Actor;
let mechanic: Actor;

const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const webp = () => new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2]);
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const input = { category: "damage", description: "The fridge door got a deep scratch." };

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function booking(customerId: string, status: "assigned" | "completed", completedAt: Date | null = new Date()) {
  const id = uuidv7();
  const code = `GC9954-${String(++seq).padStart(5, "0")}`;
  await db.insert(bookings).values({
    id,
    code,
    customerId,
    mechanicId: mechanic.userId,
    categoryId: acId,
    status,
    completedAt: status === "completed" ? completedAt : null,
    addressSnapshot: { label: "Home", line1: "12 Boring Road", area: "Patliputra", landmark: null, city: "Patna", pincode: "800001" },
    scheduledDate: "2033-04-01",
    timeSlot: "09_12",
    issueTags: [],
    inspectionFeePaise: 9900,
    totalDuePaise: 9900,
    createdBy: customerId,
    flags: [],
  });
  return { id, code };
}

const complaintOf = async (id: string) => (await db.select().from(complaints).where(eq(complaints.id, id)))[0]!;
const eventsOf = async (id: string) => db.select().from(complaintEvents).where(eq(complaintEvents.complaintId, id)).orderBy(asc(complaintEvents.id));
const noticesOf = async (userId: string, bookingId: string) =>
  (await db.select({ type: notifications.type, params: notifications.params }).from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.bookingId, bookingId)))).map(
    (n) => n.type,
  );

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await createTestUser("admin");
  opsPatna = await createTestStaff("ops_agent", ["Patna"]);
  opsGaya = await createTestStaff("ops_agent", ["Gaya"]);
  finance = await createTestStaff("finance");
  customer = await createTestUser("customer");
  other = await createTestUser("customer");
  mechanic = await createTestMechanic("approved", [acId]);
  users.push(owner.userId, opsPatna.userId, opsGaya.userId, finance.userId, customer.userId, other.userId, mechanic.userId);
});

afterAll(async () => {
  await db.delete(adminAuditLog).where(eq(adminAuditLog.action, "privacy.export"));
  await deleteTestUsers(users);
  await closeDb();
});

describe("raising a complaint", () => {
  it("only the booking's customer, only after completion and within 7 days, with valid input", async () => {
    const done = await booking(customer.userId, "completed");
    const open = await booking(customer.userId, "assigned");
    const old = await booking(customer.userId, "completed", new Date(Date.now() - COMPLAINT_WINDOW_MS - 60_000));
    await rejects(raiseComplaint(mechanic, done.id, input), "FORBIDDEN");
    await rejects(raiseComplaint(opsPatna, done.id, input), "FORBIDDEN");
    await rejects(raiseComplaint(other, done.id, input), "NOT_FOUND");
    await rejects(raiseComplaint(customer, uuidv7(), input), "NOT_FOUND");
    await rejects(raiseComplaint(customer, done.id, { category: "late", description: input.description }), "VALIDATION");
    await rejects(raiseComplaint(customer, done.id, { category: "damage", description: "  short   " }), "VALIDATION");
    await rejects(raiseComplaint(customer, done.id, { ...input, extra: 1 }), "VALIDATION");
    await rejects(raiseComplaint(customer, done.id, input, [jpeg(), jpeg(), jpeg(), jpeg()]), "LIMIT_REACHED");
    await rejects(raiseComplaint(customer, done.id, input, [new Uint8Array([1, 2, 3, 4])]), "FILE_TYPE_NOT_ALLOWED");
    await rejects(raiseComplaint(customer, done.id, input, [png()]), "FILE_TYPE_NOT_ALLOWED");
    await rejects(raiseComplaint(customer, done.id, input, [new Uint8Array()]), "VALIDATION");
    await rejects(raiseComplaint(customer, open.id, input), "NOT_ALLOWED");
    await rejects(raiseComplaint(customer, old.id, input), "COMPLAINT_WINDOW_CLOSED");
    expect(await db.select().from(complaints).where(inArray(complaints.bookingId, [done.id, open.id, old.id]))).toHaveLength(0);
  });

  it("saves the complaint with its photos, the technician and city from the booking, the first step and a notice; one per booking", async () => {
    const b = await booking(customer.userId, "completed");
    const { id } = await raiseComplaint(customer, b.id, { category: "damage", description: "  The fridge door got a deep scratch.  " }, [jpeg(), webp()]);
    const row = await complaintOf(id);
    expect(row).toMatchObject({ bookingId: b.id, raisedBy: customer.userId, mechanicId: mechanic.userId, city: "Patna", category: "damage", description: "The fridge door got a deep scratch.", status: "open" });
    expect(row.photoFileIds).toHaveLength(2);
    const stored = await db.select().from(files).where(inArray(files.id, row.photoFileIds));
    expect(stored.map((f) => [f.kind, f.ownerId, f.mime]).sort()).toEqual([
      ["complaint_photo", customer.userId, "image/jpeg"],
      ["complaint_photo", customer.userId, "image/webp"],
    ]);
    expect(stored.every((f) => f.path.startsWith(`complaint-photos/${id}/`))).toBe(true);
    expect(await readStoredFile(stored[0]!.path)).toBeTruthy();
    expect((await eventsOf(id)).map((e) => [e.event, e.actorId, e.toStatus])).toEqual([["raised", customer.userId, "open"]]);
    const [notice] = await db.select().from(notifications).where(and(eq(notifications.userId, customer.userId), eq(notifications.bookingId, b.id)));
    expect(notice).toMatchObject({ type: "complaint_received", params: { code: b.code } });

    const before = (await db.select({ id: files.id }).from(files).where(eq(files.ownerId, customer.userId))).length;
    await rejects(raiseComplaint(customer, b.id, input, [jpeg()]), "COMPLAINT_EXISTS");
    expect((await db.select({ id: files.id }).from(files).where(eq(files.ownerId, customer.userId))).length).toBe(before);
  });
});

describe("who sees it", () => {
  let b: { id: string; code: string };
  let id: string;
  let photoId: string;

  beforeAll(async () => {
    b = await booking(customer.userId, "completed");
    ({ id } = await raiseComplaint(customer, b.id, { category: "overcharge", description: "Charged twice for the same part." }, [jpeg()]));
    photoId = (await complaintOf(id)).photoFileIds[0]!;
  });

  it("the customer sees their own complaint with only the steps meant for them", async () => {
    await addComplaintNote(opsPatna, id, "Internal: called the technician");
    const own = await getOwnComplaint(customer, b.id);
    expect(own).toMatchObject({ id, category: "overcharge", status: "open", resolutionNote: null });
    expect(own!.steps.map((s) => s.event)).toEqual(["raised"]);
    expect(await getOwnComplaint(other, b.id)).toBeNull();
  });

  it("photos: the customer and staff in the city, never the technician or other cities", async () => {
    expect((await getFileForRead(customer, photoId)).id).toBe(photoId);
    expect((await getFileForRead(opsPatna, photoId)).id).toBe(photoId);
    expect((await getFileForRead(owner, photoId)).id).toBe(photoId);
    await rejects(getFileForRead(opsGaya, photoId), "FORBIDDEN");
    await rejects(getFileForRead(finance, photoId), "FORBIDDEN");
    await rejects(getFileForRead(mechanic, photoId), "FORBIDDEN");
    await rejects(getFileForRead(other, photoId), "FORBIDDEN");
    await rejects(getFileForRead(null, photoId), "UNAUTHENTICATED");
  });

  it("staff: complaint.manage in the city; elsewhere it doesn't exist", async () => {
    const list = await listComplaintsForAdmin(opsPatna, { customerId: customer.userId, status: "active" });
    expect(list.items.map((r) => r.id)).toContain(id);
    expect(list.items.find((r) => r.id === id)).toMatchObject({ bookingCode: b.code, category: "overcharge", status: "open", city: "Patna", assigneeName: null });
    expect((await listComplaintsForAdmin(opsGaya, { customerId: customer.userId })).items).toHaveLength(0);
    await rejects(listComplaintsForAdmin(finance), "FORBIDDEN");
    await rejects(getComplaintForAdmin(opsGaya, id), "NOT_FOUND");
    await rejects(getComplaintForAdmin(finance, id), "FORBIDDEN");
    await rejects(getComplaintForAdmin(opsPatna, uuidv7()), "NOT_FOUND");
    const full = await getComplaintForAdmin(opsPatna, id);
    expect(full).toMatchObject({ id, bookingCode: b.code, mechanicId: mechanic.userId });
    expect(full.events.map((e) => e.event)).toEqual(["raised", "note"]);
    expect(await complaintForBooking(opsPatna, b.id)).toEqual({ id, status: "open" });
    expect(await complaintForBooking(opsGaya, b.id)).toBeNull();
    expect(await complaintForBooking(finance, b.id)).toBeNull();
    expect(await complaintForBooking(opsPatna, uuidv7())).toBeNull();
  });

  it("counts: open ones for the badge, per customer and per technician", async () => {
    expect(await countOpenComplaints(opsPatna)).toBeGreaterThanOrEqual(1);
    expect(await countOpenComplaints(finance)).toBe(0);
    expect(await countComplaintsFor(opsPatna, { customerId: customer.userId })).toBeGreaterThanOrEqual(2);
    expect(await countComplaintsFor(opsPatna, { mechanicId: mechanic.userId })).toBeGreaterThanOrEqual(2);
    expect(await countComplaintsFor(opsGaya, { mechanicId: mechanic.userId })).toBe(0);
    expect(await countComplaintsFor(finance, { customerId: customer.userId })).toBeNull();
    expect(await countComplaintsFor(opsPatna, { customerId: other.userId })).toBe(0);
  });
});

describe("staff work on it", () => {
  let b: { id: string; code: string };
  let id: string;

  beforeAll(async () => {
    b = await booking(other.userId, "completed");
    ({ id } = await raiseComplaint(other, b.id, { category: "behaviour", description: "The technician was rude to my mother." }));
  });

  it("start → in progress, assigned to them, the customer told, audited; outside the city or without the permission it fails", async () => {
    await rejects(moveComplaint(opsGaya, id, "start"), "NOT_FOUND");
    await rejects(moveComplaint(finance, id, "start"), "FORBIDDEN");
    await rejects(moveComplaint(opsPatna, id, "reopen", "why"), "INVALID_TRANSITION");
    await rejects(moveComplaint(opsPatna, id, "escalate" as "start"), "VALIDATION");
    await moveComplaint(opsPatna, id, "start");
    expect(await complaintOf(id)).toMatchObject({ status: "in_progress", assigneeId: opsPatna.userId });
    await rejects(moveComplaint(opsPatna, id, "start"), "INVALID_TRANSITION");
    expect(await noticesOf(other.userId, b.id)).toEqual(expect.arrayContaining(["complaint_received", "complaint_in_progress"]));
    const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.action, "complaint.start"), eq(adminAuditLog.targetId, id)));
    expect(audit).toMatchObject({ adminId: opsPatna.userId, targetTable: "complaints", payload: { from: "open", to: "in_progress" } });
    expect((await listComplaintsForAdmin(opsPatna, { mine: true })).items.map((r) => r.id)).toContain(id);
    expect((await listComplaintsForAdmin(owner, { mine: true })).items.map((r) => r.id)).not.toContain(id);
  });

  it("notes need text and stay with staff", async () => {
    await rejects(addComplaintNote(opsPatna, id, "   "), "VALIDATION");
    await rejects(addComplaintNote(opsGaya, id, "hello"), "NOT_FOUND");
    await addComplaintNote(opsPatna, id, "Spoke to the technician; apologised.");
    const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.action, "complaint.note"), eq(adminAuditLog.targetId, id)));
    expect(audit?.payload).toEqual({ noteLength: 36 });
    expect((await getOwnComplaint(other, b.id))!.steps.map((s) => s.event)).toEqual(["raised", "started"]);
  });

  it("resolve needs a 10-character note for the customer; it's saved, shown to them and they're told", async () => {
    await rejects(moveComplaint(opsPatna, id, "resolve", "Sorry"), "VALIDATION");
    await moveComplaint(owner, id, "resolve", "We have warned the technician and refunded ₹100.");
    expect(await complaintOf(id)).toMatchObject({ status: "resolved", resolutionNote: "We have warned the technician and refunded ₹100.", resolvedBy: owner.userId, assigneeId: opsPatna.userId });
    expect(await noticesOf(other.userId, b.id)).toContain("complaint_resolved");
    const own = await getOwnComplaint(other, b.id);
    expect(own).toMatchObject({ status: "resolved", resolutionNote: "We have warned the technician and refunded ₹100." });
    expect(own!.steps.map((s) => s.event)).toEqual(["raised", "started", "resolved"]);
    expect((await listComplaintsForAdmin(opsPatna, { customerId: other.userId, status: "active" })).items).toHaveLength(0);
    expect((await listComplaintsForAdmin(opsPatna, { customerId: other.userId })).items).toHaveLength(1);
    expect((await listComplaintsForAdmin(opsPatna, { customerId: other.userId, status: "resolved", category: "behaviour" })).items).toHaveLength(1);
    expect((await listComplaintsForAdmin(opsPatna, { customerId: other.userId, status: "resolved", category: "damage" })).items).toHaveLength(0);
  });

  it("reopen needs a reason, goes back to in progress and clears the resolution; the timeline keeps everything", async () => {
    await rejects(moveComplaint(opsPatna, id, "reopen", ""), "VALIDATION");
    await moveComplaint(opsPatna, id, "reopen", "Customer called: still unhappy");
    expect(await complaintOf(id)).toMatchObject({ status: "in_progress", resolutionNote: null, resolvedBy: null, resolvedAt: null });
    expect(await noticesOf(other.userId, b.id)).toEqual(expect.arrayContaining(["complaint_in_progress"]));
    const full = await getComplaintForAdmin(opsPatna, id);
    expect(full.events.map((e) => [e.event, e.fromStatus, e.toStatus])).toEqual([
      ["raised", null, "open"],
      ["started", "open", "in_progress"],
      ["note", null, null],
      ["resolved", "in_progress", "resolved"],
      ["reopened", "resolved", "in_progress"],
    ]);
    expect(full.events[4]).toMatchObject({ note: "Customer called: still unhappy" });
    const actions = (await db.select({ action: adminAuditLog.action }).from(adminAuditLog).where(eq(adminAuditLog.targetId, id))).map((a) => a.action).sort();
    expect(actions).toEqual(["complaint.note", "complaint.reopen", "complaint.resolve", "complaint.start"]);
  });

  it("the complaint rate: complaints about their jobs ÷ jobs completed in the 30 days", async () => {
    const perf = await getPartnerPerformance(owner, mechanic.userId);
    expect(perf.counts.complaints).toBeGreaterThanOrEqual(3);
    expect(perf.metrics.complaints).toBe(Math.round((perf.counts.complaints / perf.counts.completed) * 100));
  });
});

describe("privacy", () => {
  it("the export lists the complaints raised; erasure empties the text and deletes the photos, the rest stays", async () => {
    const c = await createTestUser("customer");
    users.push(c.userId);
    const b = await booking(c.userId, "completed");
    const { id } = await raiseComplaint(c, b.id, { category: "quality", description: "The AC stopped cooling the next day." }, [jpeg()]);
    await moveComplaint(opsPatna, id, "resolve", "Sent the technician again for free.");
    const photo = (await db.select().from(files).where(eq(files.id, (await complaintOf(id)).photoFileIds[0]!)))[0]!;

    const json = JSON.parse((await exportUserData(owner, c.userId)).json);
    expect(json.complaintsRaised).toEqual([
      expect.objectContaining({ booking: b.code, category: "quality", description: "The AC stopped cooling the next day.", status: "resolved", resolutionNote: "Sent the technician again for free.", photos: 1 }),
    ]);

    await deleteOwnAccount(c);
    await anonymiseDeletedUsers({ now: new Date(Date.now() + 31 * 86_400_000), secret: SECRET });
    expect(await complaintOf(id)).toMatchObject({ description: "", photoFileIds: [], status: "resolved", category: "quality", resolutionNote: "Sent the technician again for free.", mechanicId: mechanic.userId });
    expect(await db.select().from(files).where(eq(files.id, photo.id))).toHaveLength(0);
    expect(await readStoredFile(photo.path)).toBeNull();
    expect((await getComplaintForAdmin(opsPatna, id)).events).toHaveLength(2);
  });
});
