import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import {
  account,
  addresses,
  adminAuditLog,
  bookingChatReads,
  bookingMessages,
  bookings,
  chatBlocks,
  customerNotes,
  files,
  leads,
  marketingSubscribers,
  mechanicDocuments,
  mechanicLedger,
  mechanicLocations,
  mechanics,
  notifications,
  profiles,
  pushSubscriptions,
  reviews,
  session,
  user,
} from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getOwnDeletionBlock } from "@/lib/data/account-deletion";
import { getCustomerForAdmin } from "@/lib/data/admin-customers";
import { anonymiseDeletedUsers, deleteOwnAccount, restoreOwnAccount } from "@/lib/services/account-deletion";
import { adminAssign } from "@/lib/services/admin-bookings";
import { readChat, sendChatMessage, sendChatPhoto } from "@/lib/services/chat";
import { setChatBlock } from "@/lib/services/chat-block";
import { hideChatMessage } from "@/lib/services/chat-moderation";
import { exportUserData } from "@/lib/export/user-data";
import { readStoredFile, saveFile } from "@/lib/files/storage";
import { DELETED_NAME, ERASE_AFTER_MS, phoneHash } from "@/lib/privacy/erasure";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P8-T02 (guides/05 §5.1): delete my account (blocked by unfinished bookings / an open partner
// balance), restore within 30 days, the daily anonymiser, and the staff JSON export. P9-T13 (06 §19.5):
// what they wrote in booking chats, exported and erased; P9-T14 (06 §19.6): the blocks made there.

const db = requireDb();
const users: string[] = [];
const SECRET = process.env.BETTER_AUTH_SECRET!;
let seq = 52_000 + Math.floor(Math.random() * 9_000);
let acId: string;
let owner: Actor;
let ops: Actor;

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function booking(customerId: string, status: "pending" | "assigned" | "completed" | "cancelled", mechanicId: string | null = null) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `GC9952-${String(++seq).padStart(5, "0")}`,
    customerId,
    mechanicId,
    categoryId: acId,
    status,
    cancelledBy: status === "cancelled" ? "customer" : null,
    addressSnapshot: { label: "Home", line1: "12 Boring Road", area: "Patliputra", landmark: "Near park", city: "Patna", pincode: "800001" },
    lat: 25.6,
    lng: 85.1,
    scheduledDate: "2033-04-01",
    timeSlot: "09_12",
    issueTags: [],
    issueNote: "Gas leak, call me on 98765",
    inspectionFeePaise: 9900,
    totalDuePaise: 9900,
    createdBy: customerId,
    flags: [],
  });
  return id;
}

async function addSession(userId: string) {
  await db.insert(session).values({ id: uuidv7(), userId, token: uuidv7(), expiresAt: new Date(Date.now() + 86_400_000) });
}

const profileOf = async (id: string) => (await db.select().from(profiles).where(eq(profiles.id, id)))[0]!;

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await createTestUser("admin");
  ops = await createTestStaff("ops_agent");
  users.push(owner.userId, ops.userId);
});

afterAll(async () => {
  await db.delete(adminAuditLog).where(eq(adminAuditLog.action, "privacy.export"));
  await deleteTestUsers(users);
  await closeDb();
});

describe("who may delete", () => {
  it("staff can't delete themselves here", async () => {
    await rejects(deleteOwnAccount(owner), "NOT_ALLOWED");
    await rejects(restoreOwnAccount(owner), "NOT_ALLOWED");
    await rejects(getOwnDeletionBlock(owner), "NOT_ALLOWED");
  });
});

describe("customer: delete, restore, erase", () => {
  let c: Actor & { phone: string };
  let open: string;
  let done: string;
  let mechanicId: string;

  beforeAll(async () => {
    c = await createTestUser("customer");
    const m = await createTestMechanic("approved", [acId]);
    mechanicId = m.userId;
    users.push(c.userId, m.userId);
    await db.update(profiles).set({ fullName: "Ravi Kumar", tags: ["vip"], blockedReason: "old note" }).where(eq(profiles.id, c.userId));
    open = await booking(c.userId, "pending");
    done = await booking(c.userId, "completed", mechanicId);
    await db.insert(reviews).values({ bookingId: done, customerId: c.userId, mechanicId, rating: 4, tags: [], comment: "Ravi from Boring Road says thanks" });
    await db.insert(addresses).values({ id: uuidv7(), userId: c.userId, label: "Home", line1: "12 Boring Road", area: "Patliputra", landmark: "Near park", city: "Patna", pincode: "800001", lat: 25.6, lng: 85.1, isDefault: true });
    await db.insert(notifications).values({ id: uuidv7(), userId: c.userId, type: "booking_completed", titleKey: "t", bodyKey: "b", params: {} });
    await db.insert(pushSubscriptions).values({ id: uuidv7(), userId: c.userId, endpoint: `https://push.example/${uuidv7()}`, p256dh: "k", auth: "a", app: "customer" });
    await db.insert(marketingSubscribers).values({ id: uuidv7(), userId: c.userId, phone: c.phone, channels: ["sms"], consentAt: new Date(), source: "profile" });
    await db.insert(customerNotes).values({ id: uuidv7(), customerId: c.userId, authorId: owner.userId, body: "Prefers mornings" });
    await db.insert(leads).values({ id: uuidv7(), type: "callback", name: "Ravi", phone: c.phone, source: "service_page" });
    await db.insert(account).values({ id: uuidv7(), accountId: c.userId, providerId: "phone-number", userId: c.userId });
    const avatarId = uuidv7();
    await saveFile(`avatars/${c.userId}/a.webp`, new Uint8Array([1, 2, 3]));
    await db.insert(files).values({ id: avatarId, ownerId: c.userId, kind: "avatar", path: `avatars/${c.userId}/a.webp`, mime: "image/webp", sizeBytes: 3 });
    await db.update(profiles).set({ avatarFileId: avatarId }).where(eq(profiles.id, c.userId));
    await saveFile(`invoices/${done}/inv-v1-en.pdf`, new Uint8Array([4]));
    await addSession(c.userId);
  });

  it("an unfinished booking blocks deleting", async () => {
    expect(await getOwnDeletionBlock(c)).toEqual({ reason: "ACTIVE_BOOKING", bookingId: open });
    await rejects(deleteOwnAccount(c), "ACTIVE_BOOKING");
    expect((await profileOf(c.userId)).deletedAt).toBeNull();
  });

  it("deletes: signed out everywhere, no push, marketing withdrawn; again → same date", async () => {
    await db.update(bookings).set({ status: "cancelled", cancelledBy: "customer" }).where(eq(bookings.id, open));
    expect(await getOwnDeletionBlock(c)).toBeNull();
    const now = new Date("2033-01-10T06:00:00Z");
    const first = await deleteOwnAccount(c, { now });
    expect(first.eraseOn.getTime()).toBe(now.getTime() + ERASE_AFTER_MS);
    expect((await profileOf(c.userId)).deletedAt).toEqual(now);
    expect(await db.select().from(session).where(eq(session.userId, c.userId))).toHaveLength(0);
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, c.userId))).toHaveLength(0);
    const [sub] = await db.select().from(marketingSubscribers).where(eq(marketingSubscribers.userId, c.userId));
    expect(sub!.unsubscribedAt).toEqual(now);
    // Nothing erased yet; staff still open the profile and see the state.
    expect((await profileOf(c.userId)).fullName).toBe("Ravi Kumar");
    expect(await getCustomerForAdmin(owner, c.userId)).toMatchObject({ deletedAt: now, anonymisedAt: null });
    expect((await deleteOwnAccount(c, { now: new Date("2033-01-12T00:00:00Z") })).eraseOn).toEqual(first.eraseOn);
  });

  it("restore clears the deletion; deleting again starts a new 30 days", async () => {
    await restoreOwnAccount(c);
    expect((await profileOf(c.userId)).deletedAt).toBeNull();
    await restoreOwnAccount(c); // not deleted: nothing to do
    await deleteOwnAccount(c, { now: new Date("2033-01-20T06:00:00Z") });
  });

  it("isn't erased before 30 days, nor while staff booked for them meanwhile", async () => {
    await anonymiseDeletedUsers({ now: new Date("2033-02-18T06:00:00Z"), secret: SECRET });
    expect((await profileOf(c.userId)).anonymisedAt).toBeNull();
    const staffBooked = await booking(c.userId, "pending");
    await anonymiseDeletedUsers({ now: new Date("2033-02-20T06:00:00Z"), secret: SECRET });
    expect((await profileOf(c.userId)).anonymisedAt).toBeNull();
    await db.update(bookings).set({ status: "cancelled", cancelledBy: "admin" }).where(eq(bookings.id, staffBooked));
  });

  it("after 30 days: identity erased, bookings and stars kept without the details", async () => {
    const now = new Date("2033-02-20T07:00:00Z");
    await anonymiseDeletedUsers({ now, secret: SECRET });
    const p = await profileOf(c.userId);
    expect(p).toMatchObject({ fullName: DELETED_NAME, phone: phoneHash(c.phone, SECRET), avatarFileId: null, tags: null, blockedReason: null, anonymisedAt: now });
    expect(p.phone).not.toContain(c.phone.slice(3));
    const [u] = await db.select().from(user).where(eq(user.id, c.userId));
    expect(u).toMatchObject({ name: DELETED_NAME, phoneNumber: null, email: `deleted-${c.userId}@deleted.invalid`, image: null });
    expect(await db.select().from(account).where(eq(account.userId, c.userId))).toHaveLength(0);

    const [addr] = await db.select().from(addresses).where(eq(addresses.userId, c.userId));
    expect(addr).toMatchObject({ label: "", line1: "", area: "", landmark: null, lat: null, lng: null, isDefault: false, city: "Patna", pincode: "800001" });
    expect(addr!.deletedAt).toEqual(now);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, done));
    expect(b).toMatchObject({ status: "completed", issueNote: null, lat: null, lng: null, totalDuePaise: 9900 });
    expect(b!.addressSnapshot).toEqual({ label: "", line1: "", area: "", landmark: null, city: "Patna", pincode: "800001" });
    const [r] = await db.select().from(reviews).where(eq(reviews.bookingId, done));
    expect(r).toMatchObject({ rating: 4, comment: null });

    expect(await db.select().from(notifications).where(eq(notifications.userId, c.userId))).toHaveLength(0);
    expect(await db.select().from(customerNotes).where(eq(customerNotes.customerId, c.userId))).toHaveLength(0);
    expect(await db.select().from(marketingSubscribers).where(eq(marketingSubscribers.phone, c.phone))).toHaveLength(0);
    expect(await db.select().from(leads).where(eq(leads.phone, c.phone))).toHaveLength(0);
    expect(await db.select().from(files).where(eq(files.ownerId, c.userId))).toHaveLength(0);
    // Files go after the commit.
    expect(await readStoredFile(`avatars/${c.userId}/a.webp`)).toBeNull();
    expect(await readStoredFile(`invoices/${done}/inv-v1-en.pdf`)).toBeNull();
  });

  it("an erased account can't be restored, and isn't touched again", async () => {
    await rejects(restoreOwnAccount(c), "NOT_ALLOWED");
    const before = await profileOf(c.userId);
    await anonymiseDeletedUsers({ now: new Date("2033-03-30T00:00:00Z"), secret: SECRET });
    expect((await profileOf(c.userId)).anonymisedAt).toEqual(before.anonymisedAt);
  });

  it("a deleted (or erased) partner can't be assigned a job", async () => {
    const m = await createTestMechanic("approved", [acId]);
    users.push(m.userId);
    const job = await booking(c.userId, "pending");
    await db.update(profiles).set({ deletedAt: new Date() }).where(eq(profiles.id, m.userId));
    await rejects(adminAssign(owner, job, { mechanicId: m.userId }), "MECHANIC_NOT_APPROVED");
    await db.update(bookings).set({ status: "cancelled", cancelledBy: "admin" }).where(eq(bookings.id, job));
  });
});

describe("partner: open jobs and balance, then erase", () => {
  let m: Actor & { phone: string };
  let customer: Actor & { phone: string };
  let job: string;

  beforeAll(async () => {
    m = await createTestMechanic("approved", [acId]);
    customer = await createTestUser("customer");
    users.push(m.userId, customer.userId);
    await db.update(mechanics).set({ isOnline: true, onlineSince: new Date(), bio: "10 years of AC work", upiId: "ravi@upi", bankAccountName: "Ravi", bankAccountNumberLast4: "1234", bankIfsc: "SBIN0000001" }).where(eq(mechanics.id, m.userId));
    await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: 25.6, lng: 85.1, accuracyM: 10, updatedAt: new Date() });
    job = await booking(customer.userId, "assigned", m.userId);
    const docFile = uuidv7();
    await saveFile(`mechanic-docs/${m.userId}/id.webp`, new Uint8Array([9]));
    await db.insert(files).values({ id: docFile, ownerId: m.userId, kind: "mechanic_doc", path: `mechanic-docs/${m.userId}/id.webp`, mime: "image/webp", sizeBytes: 1 });
    await db.insert(mechanicDocuments).values({ id: uuidv7(), mechanicId: m.userId, docType: "id_front", fileId: docFile, status: "accepted" });
    await addSession(m.userId);
  });

  it("an assigned job blocks, then an open balance blocks", async () => {
    expect(await getOwnDeletionBlock(m)).toEqual({ reason: "ACTIVE_BOOKING", bookingId: job });
    await rejects(deleteOwnAccount(m), "ACTIVE_BOOKING");
    await db.update(bookings).set({ status: "completed" }).where(eq(bookings.id, job));
    await db.insert(mechanicLedger).values({ id: uuidv7(), mechanicId: m.userId, bookingId: job, entryType: "commission", amountPaise: -2_000, createdAt: new Date() });
    expect(await getOwnDeletionBlock(m)).toEqual({ reason: "BALANCE_OPEN", balancePaise: -2_000 });
    await rejects(deleteOwnAccount(m), "BALANCE_OPEN");
  });

  it("settled → deleted: offline, location gone, signed out", async () => {
    await db.insert(mechanicLedger).values({ id: uuidv7(), mechanicId: m.userId, entryType: "adjustment", amountPaise: 2_000, note: "settled", createdBy: owner.userId, createdAt: new Date() });
    const now = new Date("2033-01-10T06:00:00Z");
    await deleteOwnAccount(m, { now });
    const [row] = await db.select().from(mechanics).where(eq(mechanics.id, m.userId));
    expect(row).toMatchObject({ isOnline: false, onlineSince: null, status: "approved" });
    expect(await db.select().from(mechanicLocations).where(eq(mechanicLocations.mechanicId, m.userId))).toHaveLength(0);
    expect(await db.select().from(session).where(eq(session.userId, m.userId))).toHaveLength(0);
  });

  it("staff export while it is deleted: the partner part, ledger and documents (no files)", async () => {
    const out = await exportUserData(owner, m.userId, { now: new Date("2033-01-11T06:00:00Z") });
    expect(out.filename).toBe(`gharcare-data-${m.userId}-2033-01-11.json`);
    const data = JSON.parse(out.json);
    expect(data.account).toMatchObject({ id: m.userId, role: "mechanic", phone: m.phone });
    expect(data.account.deletedAt).toBe("2033-01-10T06:00:00.000Z");
    expect(data.bookings).toEqual([expect.objectContaining({ as: "technician", status: "completed", service: "ac-repair" })]);
    expect(data.partner).toMatchObject({ upiId: "ravi@upi", skills: ["ac-repair"], documents: [expect.objectContaining({ type: "id_front", status: "accepted" })] });
    expect(data.partner.ledger.map((e: { amountPaise: number }) => e.amountPaise)).toEqual([-2_000, 2_000]);
    expect(JSON.stringify(data)).not.toContain("mechanic-docs/");
  });

  it("after 30 days: bank details, bio and documents erased", async () => {
    await anonymiseDeletedUsers({ now: new Date("2033-02-10T07:00:00Z"), secret: SECRET });
    const [row] = await db.select().from(mechanics).where(eq(mechanics.id, m.userId));
    expect(row).toMatchObject({ bio: null, upiId: null, bankAccountName: null, bankAccountNumberLast4: null, bankIfsc: null });
    expect(await db.select().from(mechanicDocuments).where(eq(mechanicDocuments.mechanicId, m.userId))).toHaveLength(0);
    expect(await db.select().from(files).where(eq(files.ownerId, m.userId))).toHaveLength(0);
    expect(await readStoredFile(`mechanic-docs/${m.userId}/id.webp`)).toBeNull();
    // The ledger stays (8 years).
    expect(await db.select().from(mechanicLedger).where(eq(mechanicLedger.mechanicId, m.userId))).toHaveLength(2);
    expect((await profileOf(m.userId)).fullName).toBe(DELETED_NAME);
  });
});

describe("booking chats (P9-T13)", () => {
  /** A JPEG as far as the server looks: its magic bytes and a size in the first SOF segment. */
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x06, 0x40, 0x04, 0xb0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);

  it("the export has their own messages; erased, theirs are empty and the other side's stay", async () => {
    const c = await createTestUser("customer");
    const m = await createTestMechanic("approved", [acId]);
    users.push(c.userId, m.userId);
    await db.update(profiles).set({ fullName: "Ravi Kumar" }).where(eq(profiles.id, c.userId));
    const id = await booking(c.userId, "assigned", m.userId);
    const say = (who: Actor, text: string) => sendChatMessage(who, id, { text, clientId: crypto.randomUUID() });
    const words = await say(c, "Ravi, Boring Road, second floor");
    const rude = await say(c, "Come now or else");
    const photo = await sendChatPhoto(c, id, { text: "", clientId: crypto.randomUUID() }, JPEG);
    const reply = await say(m, "Coming, Ravi ji");
    await hideChatMessage(ops, id, rude.id, "Threatens the technician");
    const photoPath = `chat-photos/${id}/${photo.photo!.id}.jpg`;
    const photoFile = await readStoredFile(photoPath);
    expect(photoFile).not.toBeNull();

    const data = JSON.parse((await exportUserData(owner, c.userId)).json);
    const code = (await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, id)))[0]!.code;
    expect(data.chatMessages).toEqual([
      { booking: code, sentAt: words.sentAt, text: "Ravi, Boring Road, second floor", photo: false, removedByGharCare: false },
      { booking: code, sentAt: rude.sentAt, text: "Come now or else", photo: false, removedByGharCare: true },
      { booking: code, sentAt: photo.sentAt, text: "", photo: true, removedByGharCare: false },
    ]);
    // Neither the technician's message nor its copy in the notification.
    expect(JSON.stringify(data)).not.toContain("Coming, Ravi ji");

    await db.update(bookings).set({ status: "completed", completedAt: new Date() }).where(eq(bookings.id, id));
    await readChat(c, id, null);
    const { rev } = await readChat(m, id, null);
    const now = new Date("2033-06-01T06:00:00Z");
    await deleteOwnAccount(c, { now: new Date("2033-04-20T06:00:00Z") });
    await anonymiseDeletedUsers({ now, secret: SECRET });

    const rows = await db.select().from(bookingMessages).where(eq(bookingMessages.bookingId, id)).orderBy(bookingMessages.id);
    expect(rows).toHaveLength(4);
    for (const row of rows.slice(0, 3)) {
      expect(row).toMatchObject({ body: "", photoFileId: null, photoWidth: null, photoHeight: null, hiddenAt: null, hiddenBy: null, hiddenReason: null, deletedAt: now, changedAt: now });
    }
    expect(rows[3]).toMatchObject({ id: reply.id, body: "Coming, Ravi ji", deletedAt: null });
    expect(await readStoredFile(photoPath)).toBeNull();
    expect(await db.select().from(files).where(eq(files.path, photoPath))).toHaveLength(0);
    // Both sides' notifications of this chat quoted a message; the technician's read mark is their own.
    expect(await db.select().from(notifications).where(eq(notifications.bookingId, id))).toHaveLength(0);
    expect((await db.select().from(bookingChatReads).where(eq(bookingChatReads.bookingId, id))).map((r) => r.userId)).toEqual([m.userId]);

    // The technician's open panel learns of it at its next poll.
    const poll = await readChat(m, id, reply.id, { since: rev });
    expect(poll.messages.map((x) => [x.from, x.text, x.removed])).toEqual([
      ["customer", "", "deleted"],
      ["customer", "", "deleted"],
      ["customer", "", "deleted"],
    ]);
  });
});

describe("blocks in the chat (P9-T14)", () => {
  it("the export has those the person made, not the one made about them; erased, both go", async () => {
    const c = await createTestUser("customer");
    const m = await createTestMechanic("approved", [acId]);
    const other = await createTestMechanic("approved", [acId]);
    users.push(c.userId, m.userId, other.userId);
    const [first, second] = [await booking(c.userId, "assigned", m.userId), await booking(c.userId, "assigned", other.userId)];
    const now = new Date("2033-03-01T06:00:00Z");
    await setChatBlock(c, first, { blocked: true, assignedAt: null }, { now });
    await setChatBlock(other, second, { blocked: true, assignedAt: null }, { now });
    const codeOf = async (id: string) => (await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, id)))[0]!.code;
    const exported = async (id: string) => JSON.parse((await exportUserData(owner, id)).json).chatBlocks;
    expect(await exported(c.userId)).toEqual([{ booking: await codeOf(first), blockedAt: now.toISOString() }]);
    expect(await exported(m.userId)).toEqual([]);
    expect(await exported(other.userId)).toEqual([{ booking: await codeOf(second), blockedAt: now.toISOString() }]);

    await db.update(bookings).set({ status: "completed", completedAt: now }).where(eq(bookings.customerId, c.userId));
    await deleteOwnAccount(c, { now: new Date("2033-04-20T06:00:00Z") });
    // Still there while the account can come back.
    expect(await db.select().from(chatBlocks).where(eq(chatBlocks.customerId, c.userId))).toHaveLength(2);
    await anonymiseDeletedUsers({ now: new Date("2033-06-01T06:00:00Z"), secret: SECRET });
    expect(await db.select().from(chatBlocks).where(eq(chatBlocks.customerId, c.userId))).toHaveLength(0);
  });
});

describe("staff export (DPDP access request)", () => {
  it("needs privacy.requests, finds only customers and partners, and is audited", async () => {
    const c = await createTestUser("customer");
    users.push(c.userId);
    await db.update(profiles).set({ fullName: "Sita Devi" }).where(eq(profiles.id, c.userId));
    const b = await booking(c.userId, "completed");
    await db.insert(leads).values({ id: uuidv7(), type: "contact", name: "Sita", phone: c.phone, message: "AMC?", source: "contact_page" });

    await rejects(exportUserData(ops, c.userId), "FORBIDDEN");
    await rejects(exportUserData(owner, owner.userId), "NOT_FOUND");
    await rejects(exportUserData(owner, uuidv7()), "NOT_FOUND");

    const data = JSON.parse((await exportUserData(owner, c.userId)).json);
    expect(data).toMatchObject({ exportVersion: 1, account: { fullName: "Sita Devi", phone: c.phone, role: "customer" }, partner: null });
    expect(data.bookings).toEqual([expect.objectContaining({ as: "customer", issueNote: "Gas leak, call me on 98765", payments: [], refunds: [], invoices: [] })]);
    expect(data.enquiries).toEqual([expect.objectContaining({ type: "contact", message: "AMC?" })]);
    expect(data.bookings[0].code).toBe((await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, b)))[0]!.code);

    const [audit] = await db
      .select()
      .from(adminAuditLog)
      .where(and(eq(adminAuditLog.adminId, owner.userId), eq(adminAuditLog.action, "privacy.export")))
      .orderBy(desc(adminAuditLog.id))
      .limit(1);
    expect(audit).toMatchObject({ targetTable: "profiles", targetId: c.userId });
  });
});
