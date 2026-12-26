import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingChatReads, bookingMessages, bookings, mechanics, notifications, profiles } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { chatBadge, chatUnread, readChat, sendChatMessage, unreadCount } from "@/lib/services/chat";
import { CHAT_AFTER_END_MS, CHAT_PER_BOOKING, CHAT_PER_MINUTE, CHAT_TECH_READ_MS } from "@/lib/bookings/chat-rules";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P9-T11 (06 §19.1, §19.3): the booking's chat between its customer and its current technician —
// the window, who reads what, idempotent sends, the limits, the read marks and one unread notice.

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
    expect(await unreadCount(id, m.userId, "technician")).toBe(0);

    // One in-app notice for the booking while unread, brought up to date by the second message.
    const notices = await chatNotices(c.userId, id);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ type: "chat_message", titleKey: "notifications.chat_message.title", readAt: null, params: { name: "Raju", text: "Is the gate open?" } });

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
    await say(nameless, id2, "  Hello\n\nthere  ");
    expect((await chatNotices(m.userId, id2))[0]!.params).toEqual({ text: "Hello there" });
    // A technician's unread counts only their own chat.
    expect(await chatUnread(m, id2)).toEqual({ open: true, unread: 1 });
  });
});
