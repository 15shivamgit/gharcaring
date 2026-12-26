import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readdir } from "node:fs/promises";
import { and, asc, eq, inArray, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookingChatReads, bookingMessages, bookings, files, notifications, profiles } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { CHAT_KEEP_MS, CHAT_TECH_READ_MS } from "@/lib/bookings/chat-rules";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getAdminDashboard } from "@/lib/data/admin-dashboard";
import { chatSummary } from "@/lib/data/chat";
import { canReadFile } from "@/lib/data/files";
import { absolutePath } from "@/lib/files/storage";
import { chatUnread, readChat, reportChatMessage, sendChatMessage, sendChatPhoto } from "@/lib/services/chat";
import { checkChatReport, hideChatMessage, openBookingChat, showChatMessage } from "@/lib/services/chat-moderation";
import { cleanUpChats } from "@/lib/services/chat-cleanup";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P9-T13 (06 §19.5): staff read a booking's chat (audited), hide a message and show it again, a side
// reports a message and staff check it, the dashboard's list, and the 180-day cleanup.

/** One booking whose photos can't be deleted (a full or read-only disk). */
const disk = vi.hoisted(() => ({ broken: "" }));
vi.mock("@/lib/files/storage", async (original) => {
  const real = await original<typeof import("@/lib/files/storage")>();
  return { ...real, removeStoredDir: (dir: string) => (dir === disk.broken ? Promise.reject(new Error("disk")) : real.removeStoredDir(dir)) };
});

const db = requireDb();
const users: string[] = [];
const NOW = new Date();
const HOUR = 60 * 60_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);
/** A city of this run's own, so the dashboard shows only these bookings. */
const CITY = `Chatpur ${uuidv7().slice(-6)}`;
const REASON = "Asks for cash outside the app";

let acId: string;
let c: Actor;
let m: Actor;
let owner: Actor;
let agent: Actor;
let finance: Actor;

async function refused(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function booking({ status = "assigned" as BookingStatus, mechanicId = m.userId as string | null, endedAt = null as Date | null, city = CITY } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Ward 3", landmark: null, city, pincode: "851101" },
    lat: 25.4,
    lng: 86.1,
    scheduledDate: addDays(todayIST(), 1),
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
    completedAt: status === "completed" ? endedAt : null,
    cancelledAt: status === "cancelled" ? endedAt : null,
  });
  return id;
}

const say = (actor: Actor, bookingId: string, text: string, ms = 0) => sendChatMessage(actor, bookingId, { text, clientId: crypto.randomUUID() }, { now: at(ms) });
/** A JPEG as far as the server looks: its magic bytes and a size in the first SOF segment. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x06, 0x40, 0x04, 0xb0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);
const snap = (actor: Actor, bookingId: string, text = "") => sendChatPhoto(actor, bookingId, { text, clientId: crypto.randomUUID() }, JPEG, { now: NOW });
const stored = async (id: string) => (await db.select().from(bookingMessages).where(eq(bookingMessages.id, id)))[0]!;
const noticesOf = (bookingId: string) => db.select().from(notifications).where(eq(notifications.bookingId, bookingId));
const audits = (bookingId: string) =>
  db
    .select({ adminId: adminAuditLog.adminId, action: adminAuditLog.action, targetTable: adminAuditLog.targetTable, payload: adminAuditLog.payload })
    .from(adminAuditLog)
    .where(eq(adminAuditLog.targetId, bookingId))
    .orderBy(asc(adminAuditLog.id));
const report = (actor: Actor, bookingId: string, messageId: string, reason = "pay_outside", now = NOW) => reportChatMessage(actor, bookingId, { messageId, reason }, { now });

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  c = await createTestUser("customer");
  m = await createTestMechanic("approved", [acId]);
  owner = await createTestStaff("super_admin");
  agent = await createTestStaff("ops_agent", [CITY]);
  finance = await createTestStaff("finance");
  users.push(c.userId, m.userId, owner.userId, agent.userId, finance.userId);
  for (const [who, fullName] of [[c, "Sita Devi"], [m, "Raju Kumar"], [agent, "Asha Singh"]] as const) await db.update(profiles).set({ fullName }).where(eq(profiles.id, who.userId));
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("staff read the chat", () => {
  it("every message with who sent it; audited once per person, booking and day, without any text", async () => {
    const id = await booking();
    await say(c, id, "Gate no. 2", -2000);
    const photo = await snap(m, id, "Model plate");
    const chat = await openBookingChat(agent, id, { now: NOW });
    expect(chat).toEqual([
      { id: expect.any(String), side: "customer", name: "Sita Devi", text: "Gate no. 2", sentAt: at(-2000).toISOString() },
      { id: photo.id, side: "technician", name: "Raju Kumar", text: "Model plate", sentAt: NOW.toISOString(), photo: photo.photo },
    ]);
    await openBookingChat(agent, id, { now: NOW });
    // Finance reads too; reading it moves nobody's read mark.
    await openBookingChat(finance, id, { now: NOW });
    expect(await chatUnread(c, id)).toEqual({ open: true, unread: 1 });
    expect(await audits(id)).toEqual([
      { adminId: agent.userId, action: "chat.view", targetTable: "bookings", payload: null },
      { adminId: finance.userId, action: "chat.view", targetTable: "bookings", payload: null },
    ]);
    // The next day is a new reading.
    await openBookingChat(agent, id, { now: at(24 * HOUR) });
    expect(await audits(id)).toHaveLength(3);
  });

  it("needs booking.view in the booking's city; a chat nobody wrote in is empty", async () => {
    const id = await booking();
    const editor = await createTestStaff("content_editor");
    const elsewhere = await createTestStaff("ops_manager", ["Patna"]);
    users.push(editor.userId, elsewhere.userId);
    for (const who of [editor, c, m]) await refused(openBookingChat(who, id), "FORBIDDEN");
    await refused(openBookingChat(elsewhere, id), "NOT_FOUND");
    await refused(openBookingChat(owner, uuidv7()), "NOT_FOUND");
    expect(await audits(id)).toEqual([]);
    expect(await openBookingChat(owner, id)).toEqual([]);

    // The booking page's card: numbers, nothing when nobody wrote.
    expect(await chatSummary(agent, { id, city: CITY })).toBeNull();
    await say(m, id, "Hello");
    expect(await chatSummary(agent, { id, city: CITY })).toEqual({ messages: 1, reported: 0 });
    await expect(chatSummary(elsewhere, { id, city: CITY })).rejects.toThrow("FORBIDDEN");
  });
});

describe("hide and show again", () => {
  it("both sides lose the text and the photo, the notice its words and its push; a poll learns of it by `since`", async () => {
    const id = await booking();
    const first = await say(m, id, "Hello", -3000);
    const bad = await snap(m, id, "Pay me directly");
    const polled = await readChat(c, id, null);
    expect(polled.rev).toBe(0);
    // As if unread, with its push still waiting.
    await db.update(notifications).set({ readAt: null, pushStatus: "pending" }).where(eq(notifications.bookingId, id));
    await db.delete(bookingChatReads).where(eq(bookingChatReads.bookingId, id));
    expect(await chatUnread(c, id)).toEqual({ open: true, unread: 2 });

    const chat = await hideChatMessage(agent, id, bad.id, `  ${REASON} `, { now: NOW });
    expect(chat[1]).toMatchObject({ id: bad.id, text: "Pay me directly", photo: bad.photo, hidden: { at: NOW.toISOString(), by: "Asha Singh", reason: REASON } });
    expect(await chatUnread(c, id)).toEqual({ open: true, unread: 1 });

    // The open panel: nothing new, but the changed message without its words and photo.
    const poll = await readChat(c, id, bad.id, { since: polled.rev });
    expect(poll.rev).toBe(NOW.getTime());
    expect(poll.messages).toEqual([{ id: bad.id, from: "technician", text: "", sentAt: bad.sentAt, removed: "hidden" }]);
    expect((await readChat(c, id, bad.id, { since: poll.rev })).messages).toEqual([]);
    // Its sender sees the same, and a first read too.
    expect((await readChat(m, id, null)).messages.map((x) => [x.id, x.text, x.removed, x.photo])).toEqual([
      [first.id, "Hello", undefined, undefined],
      [bad.id, "", "hidden", undefined],
    ]);

    const [notice] = await noticesOf(id);
    expect(notice).toMatchObject({ type: "chat_message", pushStatus: "skipped" });
    expect(notice!.params).toEqual({ name: "Raju", text: "", removed: 1, messageId: bad.id });

    // Twice changes nothing; the audit names the message and the reason, never the text.
    await hideChatMessage(owner, id, bad.id, "Another reason", { now: at(1000) });
    expect(await stored(bad.id)).toMatchObject({ hiddenBy: agent.userId, hiddenReason: REASON, body: "Pay me directly" });
    const rows = await audits(id);
    expect(rows.filter((r) => r.action === "chat.hide")).toEqual([
      { adminId: agent.userId, action: "chat.hide", targetTable: "bookings", payload: { messageId: bad.id, side: "technician", reason: REASON } },
    ]);
    expect(JSON.stringify(rows)).not.toContain("Pay me directly");
  });

  it("show again puts text, photo and notice back; the change is later than the hide even in the same moment", async () => {
    const id = await booking();
    const message = await snap(c, id, "My meter number");
    await db.update(notifications).set({ pushStatus: "sent" }).where(eq(notifications.bookingId, id));
    await hideChatMessage(agent, id, message.id, REASON, { now: NOW });
    const hiddenRev = (await readChat(m, id, null)).rev;
    const chat = await showChatMessage(agent, id, message.id, { now: NOW });
    expect(chat[0]).not.toHaveProperty("hidden");
    const poll = await readChat(m, id, message.id, { since: hiddenRev });
    expect(poll.rev).toBe(hiddenRev + 1);
    expect(poll.messages).toEqual([{ id: message.id, from: "customer", text: "My meter number", sentAt: message.sentAt, photo: message.photo }]);
    const [notice] = await noticesOf(id);
    // A push that had gone stays as it is.
    expect(notice).toMatchObject({ pushStatus: "sent" });
    expect(notice!.params).toEqual({ name: "Sita", text: "My meter number", messageId: message.id });
    await showChatMessage(agent, id, message.id);
    expect((await audits(id)).map((a) => a.action)).toEqual(["chat.hide", "chat.view", "chat.unhide"]);
  });

  it("a newer message's notice keeps its own words", async () => {
    const id = await booking();
    const old = await say(m, id, "Old one", -1000);
    const newer = await say(m, id, "Newer one");
    await hideChatMessage(agent, id, old.id, REASON);
    await showChatMessage(agent, id, old.id);
    expect((await noticesOf(id)).map((n) => n.params)).toEqual([{ name: "Raju", text: "Newer one", messageId: newer.id }]);
  });

  it("the hidden photo opens for staff only, until it is shown again", async () => {
    const id = await booking();
    const { photo, id: messageId } = await snap(m, id);
    const [file] = await db.select().from(files).where(eq(files.id, photo!.id));
    await hideChatMessage(agent, id, messageId, REASON);
    for (const [who, may] of [[c, false], [m, false], [agent, true], [finance, true]] as const) expect(await canReadFile(who, file!)).toBe(may);
    await showChatMessage(agent, id, messageId);
    for (const who of [c, m]) expect(await canReadFile(who, file!)).toBe(true);
  });

  it("needs chat.moderate in the city, a reason of 5 to 200 characters and a message of this booking", async () => {
    const id = await booking();
    const message = await say(m, id, "Hello");
    const elsewhere = await createTestStaff("ops_agent", ["Patna"]);
    users.push(elsewhere.userId);
    await refused(hideChatMessage(finance, id, message.id, REASON), "FORBIDDEN");
    await refused(showChatMessage(finance, id, message.id), "FORBIDDEN");
    await refused(checkChatReport(finance, id, message.id), "FORBIDDEN");
    await refused(hideChatMessage(elsewhere, id, message.id, REASON), "NOT_FOUND");
    for (const reason of ["", "rude", "x".repeat(201), null]) await refused(hideChatMessage(agent, id, message.id, reason), "VALIDATION");
    await refused(hideChatMessage(agent, await booking(), message.id, REASON), "NOT_FOUND");
    await refused(hideChatMessage(agent, id, uuidv7(), REASON), "NOT_FOUND");
    await db.update(bookingMessages).set({ deletedAt: NOW, body: "" }).where(eq(bookingMessages.id, message.id));
    await refused(hideChatMessage(agent, id, message.id, REASON), "NOT_FOUND");
    expect(await stored(message.id)).toMatchObject({ hiddenAt: null });
    expect(await audits(id)).toEqual([]);
  });
});

describe("reports", () => {
  it("one side reports the other's message, once; only they see the mark; staff check it or hide the message", async () => {
    const id = await booking();
    const mine = await say(c, id, "How much?", -3000);
    const pay = await say(m, id, "Pay me directly", -2000);
    const rude = await say(m, id, "Then no repair", -1000);
    await report(c, id, pay.id, "pay_outside", at(-500));
    await report(c, id, pay.id, "spam");
    await report(c, id, rude.id, "abusive");
    expect(await stored(pay.id)).toMatchObject({ reportedAt: at(-500), reportReason: "pay_outside", reportCheckedAt: null });
    expect((await readChat(c, id, null)).messages.map((x) => x.reported)).toEqual([undefined, true, true]);
    expect((await readChat(m, id, null)).messages.map((x) => x.reported)).toEqual([undefined, undefined, undefined]);
    // Their own message, an unknown one and a wrong reason.
    await refused(report(c, id, mine.id), "NOT_FOUND");
    await refused(report(c, id, uuidv7()), "NOT_FOUND");
    await refused(report(c, uuidv7(), pay.id), "NOT_FOUND");
    await refused(report(c, id, pay.id, "boring"), "VALIDATION");
    expect(await chatSummary(agent, { id, city: CITY })).toEqual({ messages: 3, reported: 2 });

    const checked = await checkChatReport(agent, id, pay.id, { now: NOW });
    expect(checked[1]!.report).toEqual({ at: at(-500).toISOString(), reason: "pay_outside", checkedAt: NOW.toISOString(), checkedBy: "Asha Singh" });
    await checkChatReport(owner, id, pay.id);
    await checkChatReport(owner, id, mine.id); // never reported: nothing to check
    // Hiding deals with an open report on the way.
    const hidden = await hideChatMessage(agent, id, rude.id, REASON, { now: at(1000) });
    expect(hidden[2]!.report).toMatchObject({ checkedAt: at(1000).toISOString(), checkedBy: "Asha Singh" });
    expect(await chatSummary(agent, { id, city: CITY })).toEqual({ messages: 3, reported: 0 });
    // A removed message can't be reported; shown again, the earlier report stays checked.
    await refused(report(m, id, rude.id), "NOT_FOUND");
    expect((await showChatMessage(agent, id, rude.id))[2]!.report!.checkedAt).toBe(at(1000).toISOString());
    expect((await audits(id)).filter((a) => a.action === "chat.report_check")).toEqual([
      { adminId: agent.userId, action: "chat.report_check", targetTable: "bookings", payload: { messageId: pay.id, side: "technician", report: "pay_outside" } },
    ]);
  });

  it("whoever may read the message may report it: also in a closed chat, not after 7 days or a reassignment", async () => {
    const id = await booking();
    const message = await say(c, id, "You are useless", -1000);
    const stranger = await createTestUser("customer");
    const second = await createTestMechanic("approved", [acId]);
    users.push(stranger.userId, second.userId);
    await refused(report(stranger, id, message.id), "NOT_FOUND");
    // Sent while Raju had the job: the next technician can't read it, so can't report it.
    await db.update(bookings).set({ mechanicId: second.userId }).where(eq(bookings.id, id));
    await refused(report(m, id, message.id), "NOT_FOUND");
    await refused(report(second, id, message.id), "NOT_FOUND");
    await db.update(bookings).set({ mechanicId: m.userId, status: "completed", completedAt: at(-CHAT_TECH_READ_MS - HOUR) }).where(eq(bookings.id, id));
    await refused(report(m, id, message.id), "NOT_FOUND");
    await db.update(bookings).set({ completedAt: at(-3 * 24 * HOUR) }).where(eq(bookings.id, id));
    await report(m, id, message.id, "abusive");
    expect(await stored(message.id)).toMatchObject({ reportReason: "abusive" });
  });

  it("Needs attention: open reports only, their bookings by the oldest report, for chat.moderate in the city", async () => {
    // Earlier tests' reports in this city are dealt with.
    await db.update(bookingMessages).set({ reportCheckedAt: NOW }).where(inArray(bookingMessages.bookingId, db.select({ id: bookings.id }).from(bookings).where(eq(bookings.city, CITY))));
    const later = await booking();
    const sooner = await booking();
    const checked = await booking();
    for (const [id, times] of [[later, [-100, -5000]], [sooner, [-9000]], [checked, [-20_000]]] as const) {
      for (const ms of times) await report(c, id, (await say(m, id, `Pay me ${ms}`, ms - 10_000)).id, "spam", at(ms));
    }
    await checkChatReport(agent, checked, (await openBookingChat(agent, checked))[0]!.id);
    const board = await getAdminDashboard(agent, { now: NOW });
    expect(board.reportedChatMessages).toBe(3);
    expect(board.reportedChats.map((b) => b.id)).toEqual([sooner, later]);
    expect(board.reportedChats[0]).toMatchObject({ city: CITY, customerName: "Sita Devi", category: { nameEn: expect.any(String) } });
    expect((await getAdminDashboard(owner, { now: NOW, city: CITY })).reportedChats).toHaveLength(2);
    // Another city, or a role that can't moderate: nothing.
    const elsewhere = await createTestStaff("ops_agent", ["Nowhere"]);
    users.push(elsewhere.userId);
    for (const who of [elsewhere, finance]) expect(await getAdminDashboard(who, { now: NOW, city: CITY })).toMatchObject({ reportedChats: [], reportedChatMessages: 0 });
  });
});

describe("cron chat-cleanup", () => {
  const folder = async (id: string) => readdir(absolutePath(`chat-photos/${id}`)).catch(() => []);
  const filesOf = (id: string) => db.select({ id: files.id }).from(files).where(like(files.path, `chat-photos/${id}/%`));
  const messagesOf = async (id: string) => (await db.select({ id: bookingMessages.id }).from(bookingMessages).where(eq(bookingMessages.bookingId, id))).length;
  /** A chat of two messages, one with a photo, whose booking ended `ago` ago. */
  async function ended(status: "completed" | "cancelled", ago: number) {
    const id = await booking();
    await say(c, id, "Hello");
    await snap(m, id, "Model plate");
    await readChat(c, id, null);
    await db
      .update(bookings)
      .set(status === "completed" ? { status, completedAt: at(-ago) } : { status, cancelledAt: at(-ago) })
      .where(eq(bookings.id, id));
    return id;
  }

  beforeEach(async () => {
    disk.broken = "";
    await cleanUpChats({ now: NOW }); // whatever an interrupted run left
  });

  it("180 days after the end: messages, photos, read marks and chat notices go; newer and unfinished chats stay", async () => {
    const done = await ended("completed", CHAT_KEEP_MS);
    const cancelled = await ended("cancelled", CHAT_KEEP_MS + HOUR);
    const recent = await ended("completed", CHAT_KEEP_MS - HOUR);
    const running = await booking();
    await say(c, running, "Hello");
    await db.insert(notifications).values({ id: uuidv7(), userId: c.userId, bookingId: done, type: "booking_completed", titleKey: "t", bodyKey: "b", params: {} });
    expect(await folder(done)).toHaveLength(1);

    expect(await cleanUpChats({ now: NOW })).toEqual({ bookings: 2, messages: 4, photos: 2 });
    for (const id of [done, cancelled]) {
      expect(await messagesOf(id)).toBe(0);
      expect(await filesOf(id)).toEqual([]);
      expect(await folder(id)).toEqual([]);
      expect(await db.select().from(bookingChatReads).where(eq(bookingChatReads.bookingId, id))).toEqual([]);
    }
    // The booking and its other notifications stay.
    expect((await noticesOf(done)).map((n) => n.type)).toEqual(["booking_completed"]);
    expect(await messagesOf(recent)).toBe(2);
    expect(await folder(recent)).toHaveLength(1);
    expect(await messagesOf(running)).toBe(1);
    expect(await cleanUpChats({ now: NOW })).toEqual({ bookings: 0, messages: 0, photos: 0 });
    await db.update(bookings).set({ status: "assigned", completedAt: null }).where(eq(bookings.id, recent));
  });

  it("a booking that fails is left for the next run, the others go on, and the job ends in error", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const first = await ended("completed", CHAT_KEEP_MS + HOUR);
    const second = await ended("completed", CHAT_KEEP_MS + HOUR);
    disk.broken = `chat-photos/${first}`;
    await expect(cleanUpChats({ now: NOW })).rejects.toThrow("disk");
    expect(quiet).toHaveBeenCalledWith("[chat-cleanup] booking failed", first, "disk");
    expect(await messagesOf(first)).toBe(2);
    expect(await messagesOf(second)).toBe(0);
    disk.broken = "";
    expect(await cleanUpChats({ now: NOW })).toEqual({ bookings: 1, messages: 2, photos: 1 });
    quiet.mockRestore();
  });

  it("stops at its time budget; the next run goes on", async () => {
    for (let i = 0; i < 3; i++) await ended("cancelled", CHAT_KEEP_MS + HOUR);
    let tick = 0;
    expect((await cleanUpChats({ now: NOW, budgetMs: 2, clock: () => tick++ })).bookings).toBe(1);
    expect((await cleanUpChats({ now: NOW })).bookings).toBe(2);
  });
});

describe("a message staff hid, then its sender's account", () => {
  it("is not found once deleted: nothing to show again", async () => {
    const id = await booking();
    const message = await say(m, id, "Hello");
    await hideChatMessage(agent, id, message.id, REASON);
    await db.update(bookingMessages).set({ deletedAt: NOW, body: "", hiddenAt: null }).where(and(eq(bookingMessages.id, message.id)));
    await refused(showChatMessage(agent, id, message.id), "NOT_FOUND");
    expect((await openBookingChat(agent, id))[0]).toMatchObject({ deleted: true, text: "" });
    expect((await readChat(c, id, null)).messages[0]).toMatchObject({ removed: "deleted", text: "" });
  });
});
