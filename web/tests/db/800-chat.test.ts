import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdir } from "node:fs/promises";
import { and, count, eq, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingChatReads, bookingMessages, bookings, files, mechanics, notifications, profiles } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { chatBadge, chatUnread, readChat, sendChatMessage, sendChatPhoto, type ChatMessageView } from "@/lib/services/chat";
import { canReadFile } from "@/lib/data/files";
import { absolutePath, readStoredFile } from "@/lib/files/storage";
import { CHAT_AFTER_END_MS, CHAT_PER_BOOKING, CHAT_PER_MINUTE, CHAT_TECH_READ_MS } from "@/lib/bookings/chat-rules";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P9-T11 (06 §19.1, §19.3): the booking's chat between its customer and its current technician —
// the window, who reads what, idempotent sends, the limits, the read marks and one unread notice.
// P9-T12 (06 §19.4): photos — checked again, stored privately, the read rule, the 20-photo cap.

const db = requireDb();
const users: string[] = [];
const NOW = new Date();
const HOUR = 60 * 60_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

let acId: string;
let c: Actor;
let other: Actor;

async function refused(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function technician(status: "approved" | "suspended" = "approved"): Promise<Actor> {
  const m = await createTestMechanic(status, [acId]);
  users.push(m.userId);
  await db.update(profiles).set({ fullName: "Raju Kumar" }).where(eq(profiles.id, m.userId));
  return m;
}

async function booking(
  mechanicId: string | null,
  { status = "assigned" as BookingStatus, completedAt = null as Date | null, cancelledAt = null as Date | null, customer = c } = {},
) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: customer.userId,
    mechanicId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Ward 3", landmark: null, city: "Begusarai", pincode: "851101" },
    lat: 25.4,
    lng: 86.1,
    scheduledDate: addDays(todayIST(), 1),
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: customer.userId,
    flags: [],
    assignedAt: mechanicId ? at(-HOUR) : null,
    completedAt,
    cancelledAt,
  });
  return id;
}

const say = (actor: Actor, bookingId: string, text: string, now = NOW, clientId = crypto.randomUUID()) => sendChatMessage(actor, bookingId, { text, clientId }, { now });
const chatNotices = (userId: string, bookingId: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.bookingId, bookingId)));

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  c = await createTestUser("customer");
  other = await createTestUser("customer");
  users.push(c.userId, other.userId);
  await db.update(profiles).set({ fullName: "Sita Devi" }).where(eq(profiles.id, c.userId));
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("sendChatMessage and readChat", () => {
  it("the customer and the technician exchange messages; each reads them in order with who sent them", async () => {
    const m = await technician();
    const id = await booking(m.userId);

    const first = await say(c, id, "  Gate no. 2,\r\nnear the temple  ", at(-3000));
    expect(first).toMatchObject({ from: "me", text: "Gate no. 2,\nnear the temple" });
    expect(first.clientId).toBeTruthy();
    const reply = await say(m, id, "OK, on my way", at(-2000));
    expect(reply.from).toBe("me");

    const forCustomer = await readChat(c, id, null, { now: NOW });
    expect(forCustomer.open).toBe(true);
    expect(forCustomer.messages.map((x) => [x.from, x.text])).toEqual([
      ["me", "Gate no. 2,\nnear the temple"],
      ["technician", "OK, on my way"],
    ]);
    // Only my own messages carry their client id.
    expect(forCustomer.messages[1]!.clientId).toBeUndefined();
    expect((await readChat(m, id, null, { now: NOW })).messages.map((x) => x.from)).toEqual(["customer", "me"]);

    // `after` answers only what is newer.
    const later = await say(m, id, "Reached", at(-1000));
    const next = await readChat(c, id, reply.id, { now: NOW });
    expect(next.messages.map((x) => x.id)).toEqual([later.id]);
    expect((await readChat(c, id, later.id, { now: NOW })).messages).toEqual([]);
  });

  it("ids grow within a booking even when messages share a millisecond", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    const sent = [];
    for (let i = 0; i < 5; i++) sent.push(await say(i % 2 ? m : c, id, `same ms ${i}`, NOW));
    expect(sent.map((x) => x.id)).toEqual([...sent.map((x) => x.id)].sort());
    expect((await readChat(c, id, sent[2]!.id)).messages.map((x) => x.text)).toEqual(["same ms 3", "same ms 4"]);
  });

  it("a retried send with the same client id stores one message, also when two arrive at once", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    const clientId = crypto.randomUUID();
    const [a, b] = await Promise.all([say(c, id, "Bring the remote", NOW, clientId), say(c, id, "Bring the remote", NOW, clientId)]);
    expect(a.id).toBe(b.id);
    expect(await say(c, id, "something else", NOW, clientId)).toMatchObject({ id: a.id, text: "Bring the remote" });
    expect(await db.select().from(bookingMessages).where(eq(bookingMessages.bookingId, id))).toHaveLength(1);
    // The same client id on another booking is refused.
    await refused(say(c, await booking(m.userId), "hi", NOW, clientId), "VALIDATION");
  });

  it("strangers, empty or too long text and bad client ids are refused", async () => {
    const m = await technician();
    const stranger = await technician();
    const id = await booking(m.userId);
    await refused(say(other, id, "hi"), "NOT_FOUND");
    await refused(say(stranger, id, "hi"), "NOT_FOUND");
    await refused(say(c, uuidv7(), "hi"), "NOT_FOUND");
    await refused(readChat(other, id, null), "NOT_FOUND");
    await refused(readChat(stranger, id, null), "NOT_FOUND");
    await refused(readChat(c, uuidv7(), null), "NOT_FOUND");
    await refused(chatUnread(stranger, id), "NOT_FOUND");
    await refused(chatUnread(c, uuidv7()), "NOT_FOUND");
    expect(await chatBadge(stranger, id)).toBeNull();
    await refused(say(c, id, "   \n  "), "VALIDATION");
    await refused(say(c, id, "x".repeat(1001)), "VALIDATION");
    await refused(sendChatMessage(c, id, { text: "hi", clientId: "not-a-uuid" }), "VALIDATION");
    await refused(sendChatMessage(c, id, null), "VALIDATION");
    expect(await say(c, id, "x".repeat(1000))).toMatchObject({ from: "me" });
  });

  it("the window: closed before anyone is assigned and 24 h after the end; read-only after", async () => {
    const m = await technician();
    // Pending: nobody to write to, and nothing to read yet.
    const pending = await booking(null, { status: "pending" });
    await refused(say(c, pending, "hello"), "CHAT_CLOSED");
    await refused(readChat(c, pending, null), "NOT_FOUND");
    expect(await chatBadge(c, pending)).toBeNull();

    const done = await booking(m.userId, { status: "completed", completedAt: at(-CHAT_AFTER_END_MS + HOUR) });
    await say(m, done, "Thanks!");
    expect((await chatUnread(c, done)).open).toBe(true);

    const old = await booking(m.userId, { status: "completed", completedAt: at(-CHAT_AFTER_END_MS - 1000) });
    await refused(say(c, old, "one more thing"), "CHAT_CLOSED");
    await refused(say(m, old, "one more thing"), "CHAT_CLOSED");
    const read = await readChat(c, old, null, { now: NOW });
    expect(read.open).toBe(false);
    // Closed and never used: no Chat button (P9-T13). With messages it stays, to read them.
    for (const who of [c, m]) expect(await chatBadge(who, old, { now: NOW })).toBeNull();
    for (const who of [c, m]) expect(await chatBadge(who, done, { now: at(2 * HOUR) })).toMatchObject({ open: false });

    const cancelled = await booking(m.userId, { status: "cancelled", cancelledAt: at(-HOUR) });
    expect(await say(c, cancelled, "Sorry, cancelled")).toMatchObject({ from: "me" });
    const cancelledLong = await booking(m.userId, { status: "cancelled", cancelledAt: at(-CHAT_AFTER_END_MS - 1000) });
    await refused(say(m, cancelledLong, "hello"), "CHAT_CLOSED");
  });

  it("a technician reads only their own messages, for 7 days; after a reassignment the earlier one is out and the customer keeps all", async () => {
    const first = await technician();
    const second = await technician();
    const id = await booking(first.userId);
    await say(c, id, "To the first one");
    await say(first, id, "Hello from the first");

    // Staff reassign the booking.
    await db.update(bookings).set({ mechanicId: second.userId }).where(eq(bookings.id, id));
    await refused(readChat(first, id, null), "NOT_FOUND");
    await refused(say(first, id, "still here?"), "NOT_FOUND");
    expect((await readChat(second, id, null)).messages).toEqual([]);
    await say(c, id, "To the second one");
    expect((await readChat(second, id, null)).messages.map((x) => x.text)).toEqual(["To the second one"]);
    expect((await readChat(c, id, null)).messages.map((x) => [x.from, x.text])).toEqual([
      ["me", "To the first one"],
      ["technician", "Hello from the first"],
      ["me", "To the second one"],
    ]);

    // Unassigned (back to pending): the customer still reads the earlier chat; nobody can write.
    await db.update(bookings).set({ mechanicId: null, status: "pending" }).where(eq(bookings.id, id));
    const read = await readChat(c, id, null);
    expect(read.open).toBe(false);
    expect(read.messages).toHaveLength(3);
    await refused(say(c, id, "hello?"), "CHAT_CLOSED");

    // 7 days after the end the technician no longer reads it.
    const tech = await technician();
    const ended = await booking(tech.userId, { status: "completed", completedAt: at(-CHAT_TECH_READ_MS + HOUR) });
    expect((await readChat(tech, ended, null, { now: NOW })).open).toBe(false);
    const gone = await booking(tech.userId, { status: "completed", completedAt: at(-CHAT_TECH_READ_MS - 1000) });
    await refused(readChat(tech, gone, null, { now: NOW }), "NOT_FOUND");
    // The customer still reads theirs.
    expect((await readChat(c, gone, null, { now: NOW })).open).toBe(false);
  });

  it("a blocked customer and a suspended partner can't write", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    await db.update(profiles).set({ isBlocked: true }).where(eq(profiles.id, c.userId));
    try {
      await refused(say(c, id, "hello"), "FORBIDDEN");
    } finally {
      await db.update(profiles).set({ isBlocked: false }).where(eq(profiles.id, c.userId));
    }
    await db.update(mechanics).set({ status: "suspended" }).where(eq(mechanics.id, m.userId));
    await refused(say(m, id, "hello"), "FORBIDDEN");
    expect(await say(c, id, "hello")).toMatchObject({ from: "me" });
  });

  it("20 a minute per sender, 500 per booking", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    for (let i = 0; i < CHAT_PER_MINUTE; i++) await say(c, id, `m${i}`, at(-30_000 + i));
    await refused(say(c, id, "one too many"), "RATE_LIMITED");
    // The other side has its own minute; a minute later the customer may write again.
    expect(await say(m, id, "slow down")).toMatchObject({ from: "me" });
    expect(await say(c, id, "ok", at(60_000))).toMatchObject({ from: "me" });

    const full = await booking(m.userId);
    await db.insert(bookingMessages).values(
      Array.from({ length: CHAT_PER_BOOKING }, (_, i) => ({
        id: uuidv7(NOW.getTime() - 10 * HOUR + i),
        bookingId: full,
        senderId: c.userId,
        senderRole: "customer" as const,
        mechanicId: m.userId,
        clientId: crypto.randomUUID(),
        body: `old ${i}`,
        createdAt: at(-10 * HOUR),
      })),
    );
    await refused(say(m, full, "hi"), "LIMIT_REACHED");
    // The first read answers the newest 200.
    const read = await readChat(c, full, null);
    expect(read.messages).toHaveLength(200);
    expect(read.messages.at(-1)!.text).toBe(`old ${CHAT_PER_BOOKING - 1}`);
  });
});

describe("unread counts, read marks and notices", () => {
  it("unread counts the other side's messages after my mark; reading moves the mark and marks the notices read", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    expect(await chatBadge(c, id)).toEqual({ open: true, unread: 0 });

    await say(m, id, "Coming at 2", at(-3000));
    const second = await say(m, id, "Is the gate open?", at(-2000));
    expect(await chatUnread(c, id)).toEqual({ open: true, unread: 2 });
    // My own messages never count for me.
    expect(await chatUnread(m, id)).toEqual({ open: true, unread: 0 });

    // One in-app notice for the booking while unread, brought up to date by the second message.
    const notices = await chatNotices(c.userId, id);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ type: "chat_message", titleKey: "notifications.chat_message.title", readAt: null, params: { name: "Raju", text: "Is the gate open?", messageId: second.id } });

    const read = await readChat(c, id, null, { now: NOW });
    expect(read.readUpTo).toBeNull();
    expect(await chatUnread(c, id)).toEqual({ open: true, unread: 0 });
    expect((await chatNotices(c.userId, id))[0]!.readAt).not.toBeNull();
    const [mark] = await db.select().from(bookingChatReads).where(and(eq(bookingChatReads.bookingId, id), eq(bookingChatReads.userId, c.userId)));
    expect(mark!.lastReadId).toBe(second.id);
    // An older `after` never moves the mark back.
    await readChat(c, id, uuidv7(NOW.getTime() - 5 * HOUR));
    expect((await db.select().from(bookingChatReads).where(and(eq(bookingChatReads.bookingId, id), eq(bookingChatReads.userId, c.userId))))[0]!.lastReadId).toBe(second.id);
    expect((await readChat(c, id, null)).readUpTo).toBe(second.id);

    // A message after the notice was read: a new row.
    await say(m, id, "Here now");
    expect((await chatNotices(c.userId, id)).filter((n) => n.readAt === null)).toHaveLength(1);
    expect(await chatNotices(c.userId, id)).toHaveLength(2);

    // To the technician: job_chat_message with the customer's first name; no name → none in params.
    await say(c, id, "Coming down");
    const [toTech] = await chatNotices(m.userId, id);
    expect(toTech).toMatchObject({ type: "job_chat_message", params: { name: "Sita", text: "Coming down" } });
    const nameless = await createTestUser("customer");
    users.push(nameless.userId);
    const id2 = await booking(m.userId, { customer: nameless });
    const hello = await say(nameless, id2, "  Hello\n\nthere  ");
    expect((await chatNotices(m.userId, id2))[0]!.params).toEqual({ text: "Hello there", messageId: hello.id });
    // A technician's unread counts only their own chat.
    expect(await chatUnread(m, id2)).toEqual({ open: true, unread: 1 });
  });

  it("writing isn't reading: a message of the other side stored just before mine stays unread, and the next poll brings it", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    const a = await say(m, id, "Hello", at(-3000));
    await readChat(c, id, null);
    // The customer's panel has polled up to `a`; both write before its next poll.
    const y = await say(m, id, "Which gate?", at(-2000));
    const z = await say(c, id, "I am at home", at(-1000));
    expect(await chatUnread(c, id)).toEqual({ open: true, unread: 1 });
    expect((await readChat(c, id, a.id)).messages.map((x) => x.id)).toEqual([y.id, z.id]);
    expect(await chatUnread(c, id)).toEqual({ open: true, unread: 0 });
  });
});

/** A JPEG as far as the server looks: its magic bytes and a size in the first SOF segment. */
function jpeg(width = 1200, height = 1600, pad = 0): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  const bytes = new Uint8Array(head.length + pad + 2);
  bytes.set(head);
  bytes.set([0xff, 0xd9], head.length + pad);
  return bytes;
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0]);
const snap = (actor: Actor, bookingId: string, { text = "", clientId = crypto.randomUUID(), bytes = jpeg(), now = NOW } = {}) =>
  sendChatPhoto(actor, bookingId, { text, clientId }, bytes, { now });
const fileOf = async (m: ChatMessageView) => (await db.select().from(files).where(eq(files.id, m.photo!.id)))[0]!;
/** The booking's chat photos on disk. */
async function onDisk(bookingId: string): Promise<string[]> {
  try {
    return await readdir(absolutePath(`chat-photos/${bookingId}`));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

describe("sendChatPhoto and the photo's read rule (P9-T12)", () => {
  it("each side sends a photo and reads the other's: stored privately with its size, opened only by the booking's people", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    const mine = await snap(c, id, { bytes: jpeg(1200, 1600), now: at(-2000) });
    expect(mine).toMatchObject({ from: "me", text: "", photo: { width: 1200, height: 1600 } });
    const theirs = await snap(m, id, { text: "  Model plate \r\n", bytes: jpeg(1600, 900), now: at(-1000) });
    expect(theirs).toMatchObject({ text: "Model plate", photo: { width: 1600, height: 900 } });

    // The read API carries the photo to the other side.
    expect((await readChat(m, id, null, { now: NOW })).messages.map((x) => [x.from, x.text, x.photo])).toEqual([
      ["customer", "", mine.photo],
      ["me", "Model plate", theirs.photo],
    ]);
    expect((await readChat(c, id, null, { now: NOW })).messages.map((x) => x.photo)).toEqual([mine.photo, theirs.photo]);

    const file = await fileOf(mine);
    expect(file).toMatchObject({ ownerId: c.userId, kind: "chat_photo", mime: "image/jpeg", path: `chat-photos/${id}/${mine.photo!.id}.jpg`, sizeBytes: jpeg().byteLength });
    expect(await readStoredFile(file.path)).toEqual(Buffer.from(jpeg(1200, 1600)));
    expect((await onDisk(id)).sort()).toEqual([`${mine.photo!.id}.jpg`, `${theirs.photo!.id}.jpg`].sort());

    expect(await canReadFile(m, file)).toBe(true);
    expect(await canReadFile(c, await fileOf(theirs))).toBe(true);
    expect(await canReadFile(other, file)).toBe(false);
    expect(await canReadFile(null, file)).toBe(false);
    // Staff: booking.view in the booking's city.
    const here = await createTestStaff("ops_manager", ["Begusarai"]);
    const elsewhere = await createTestStaff("ops_manager", ["Patna"]);
    const editor = await createTestStaff("content_editor");
    users.push(here.userId, elsewhere.userId, editor.userId);
    expect(await canReadFile(here, file)).toBe(true);
    expect(await canReadFile(elsewhere, file)).toBe(false);
    expect(await canReadFile(editor, file)).toBe(false);

    // A photo without words: the notice keeps an empty text (shown as "📷 Photo", catalog).
    expect((await chatNotices(m.userId, id))[0]!.params).toEqual({ name: "Sita", text: "", messageId: mine.id });
  });

  it("a stranger, a closed chat and a wrong or too-big file are refused, and nothing stays on disk", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    await refused(snap(other, id), "NOT_FOUND");
    await refused(snap(c, uuidv7()), "NOT_FOUND");
    await refused(snap(c, id, { bytes: new Uint8Array() }), "VALIDATION");
    await refused(snap(c, id, { bytes: jpeg(1200, 1600, 400_000) }), "FILE_TOO_LARGE");
    await refused(snap(c, id, { bytes: PNG }), "FILE_TYPE_NOT_ALLOWED");
    await refused(snap(c, id, { bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) }), "FILE_TYPE_NOT_ALLOWED");
    // JPEG bytes without a size, and a side over 1600 px.
    await refused(snap(c, id, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0]) }), "FILE_TYPE_NOT_ALLOWED");
    await refused(snap(c, id, { bytes: jpeg(2000, 1000) }), "FILE_TYPE_NOT_ALLOWED");
    await refused(snap(c, id, { text: "x".repeat(1001) }), "VALIDATION");
    await refused(sendChatPhoto(c, id, { text: "", clientId: "nope" }, jpeg()), "VALIDATION");
    const done = await booking(m.userId, { status: "completed", completedAt: at(-25 * HOUR) });
    await refused(snap(c, done), "CHAT_CLOSED");
    expect(await onDisk(id)).toEqual([]);
    expect(await onDisk(done)).toEqual([]);
    expect(await db.select().from(bookingMessages).where(eq(bookingMessages.bookingId, id))).toEqual([]);

    // Refused inside the transaction (a blocked customer): the file written for it is removed again.
    const blocked = await createTestUser("customer");
    users.push(blocked.userId);
    const bid = await booking(m.userId, { customer: blocked });
    await db.update(profiles).set({ isBlocked: true }).where(eq(profiles.id, blocked.userId));
    await refused(snap(blocked, bid), "FORBIDDEN");
    expect(await onDisk(bid)).toEqual([]);
    expect(await db.select().from(files).where(sql`${files.path} LIKE ${`chat-photos/${bid}/%`}`)).toEqual([]);
  });

  it("after a reassignment the previous technician can't open the photos, not even their own; the new one sees those sent with them", async () => {
    const m1 = await technician();
    const m2 = await technician();
    const id = await booking(m1.userId);
    const own = await snap(m1, id, { text: "Old part", now: at(-3000) });
    const before = await snap(c, id, { now: at(-2000) });
    expect(await canReadFile(m1, await fileOf(own))).toBe(true);

    await db.update(bookings).set({ mechanicId: m2.userId }).where(eq(bookings.id, id));
    expect(await canReadFile(m1, await fileOf(own))).toBe(false);
    expect(await canReadFile(m1, await fileOf(before))).toBe(false);
    // Sent while the earlier technician had the job: not the new one's either.
    expect(await canReadFile(m2, await fileOf(before))).toBe(false);
    const after = await snap(c, id, { now: at(-1000) });
    expect(await canReadFile(m2, await fileOf(after))).toBe(true);
    for (const message of [own, before, after]) expect(await canReadFile(c, await fileOf(message))).toBe(true);

    // The technician reads them until 7 days after the job; the customer still does.
    await db.update(bookings).set({ status: "completed", completedAt: at(-CHAT_TECH_READ_MS - HOUR) }).where(eq(bookings.id, id));
    expect(await canReadFile(m2, await fileOf(after))).toBe(false);
    expect(await canReadFile(c, await fileOf(after))).toBe(true);
  });

  it("20 photos per booking; two sends with one client id store one photo and remove the other file", async () => {
    const m = await technician();
    const id = await booking(m.userId);
    for (let i = 0; i < 19; i++) await snap(i % 2 ? m : c, id, { now: at(-HOUR + i * 1000) });
    // Both pass the first checks and write a file; the second finds the first stored and removes its own.
    const twin = crypto.randomUUID();
    const [a, b] = await Promise.all([snap(c, id, { clientId: twin, now: at(-1000) }), snap(c, id, { clientId: twin, bytes: jpeg(800, 600), now: at(-1000) })]);
    expect(a).toEqual(b);
    expect((await snap(c, id, { clientId: twin })).photo).toEqual(a.photo);

    await expect(snap(m, id)).rejects.toSatisfy((e) => e instanceof AppError && e.code === "LIMIT_REACHED" && e.message === "photos");
    // Words still go.
    await say(m, id, "No more photos, then");
    const [stored] = await db.select({ n: count() }).from(files).where(sql`${files.path} LIKE ${`chat-photos/${id}/%`}`);
    expect(stored!.n).toBe(20);
    expect(await onDisk(id)).toHaveLength(20);
  });
});
