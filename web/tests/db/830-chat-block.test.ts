import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdir } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookings, chatBlocks, mechanics, notifications, profiles } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { CHAT_AFTER_END_MS, CHAT_TECH_READ_MS } from "@/lib/bookings/chat-rules";
import { todayIST } from "@/lib/utils/dates";
import { getBookingForAdmin, listAssignableMechanics } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { chatBlocksForStaff, listOwnChatBlocks } from "@/lib/data/chat-blocks";
import { absolutePath } from "@/lib/files/storage";
import { adminAssign } from "@/lib/services/admin-bookings";
import { chatBadge, chatUnread, readChat, reportChatMessage, sendChatMessage, sendChatPhoto } from "@/lib/services/chat";
import { removeOwnChatBlock, setChatBlock } from "@/lib/services/chat-block";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P9-T14 (06 §19.6): the customer or the technician blocks the other in the chat — closed for both in
// every booking they share, undone only by the one who blocked, seen by staff, and staff need a reason
// to put the two together. Dispatch and staff Offer: 250, 400. Erasure and export: 520.

const db = requireDb();
const users: string[] = [];
const NOW = new Date();
const HOUR = 60 * 60_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);
const ASSIGNED_AT = at(-HOUR);
/** A JPEG as far as the server looks: its magic bytes and a size in the first SOF segment. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x06, 0x40, 0x04, 0xb0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]);

let acId: string;
let desk: Actor;
let slot = 1;

async function refused(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function customer(fullName: string | null = "Sita Devi"): Promise<Actor> {
  const c = await createTestUser("customer");
  users.push(c.userId);
  await db.update(profiles).set({ fullName }).where(eq(profiles.id, c.userId));
  return c;
}

async function technician(fullName: string | null = "Raju Kumar"): Promise<Actor> {
  const m = await createTestMechanic("approved", [acId]);
  users.push(m.userId);
  await db.update(profiles).set({ fullName }).where(eq(profiles.id, m.userId));
  await db.update(mechanics).set({ baseCity: "Begusarai" }).where(eq(mechanics.id, m.userId));
  return m;
}

/** Each on its own day, so nobody is busy. */
async function booking(c: Actor, mechanicId: string | null, { status = (mechanicId ? "assigned" : "pending") as BookingStatus, completedAt = null as Date | null } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Ward 3", landmark: null, city: "Begusarai", pincode: "851101" },
    lat: 25.4,
    lng: 86.1,
    scheduledDate: addDays(todayIST(), 30 + slot++),
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
    assignedAt: mechanicId ? ASSIGNED_AT : null,
    completedAt,
  });
  return id;
}

const say = (who: Actor, bookingId: string, text = "hello") => sendChatMessage(who, bookingId, { text, clientId: crypto.randomUUID() }, { now: NOW });
/** As the pages send it: the customer's with the assignment it shows, the technician's without. */
const block = (who: Actor, bookingId: string, blocked = true, now = NOW) => setChatBlock(who, bookingId, { blocked, assignedAt: who.role === "customer" ? ASSIGNED_AT.getTime() : null }, { now });
const rowsOf = (c: Actor) => db.select().from(chatBlocks).where(eq(chatBlocks.customerId, c.userId)).orderBy(chatBlocks.createdAt, chatBlocks.id);
const codeOf = async (id: string) => (await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, id)))[0]!.code;

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  desk = await createTestStaff("ops_agent");
  users.push(desk.userId);
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("setChatBlock", () => {
  it("the customer blocks: closed for both in every booking the two share, and only there; the technician sees just a closed chat", async () => {
    const [c, m] = [await customer(), await technician()];
    const id = await booking(c, m.userId);
    const later = await booking(c, m.userId);
    const withAnother = await booking(c, (await technician("Mohan Lal")).userId);
    const c2 = await customer("Gita");
    const ofAnother = await booking(c2, m.userId);
    await say(c, id, "Gate no. 2");
    const theirs = await say(m, id, "Pay me directly");
    const noticesBefore = await db.select().from(notifications).where(eq(notifications.bookingId, id));

    expect(await block(c, id)).toEqual({ open: false, blockedByMe: true });
    expect(await rowsOf(c)).toEqual([{ id: expect.any(String), customerId: c.userId, mechanicId: m.userId, blockedBy: "customer", bookingId: id, createdAt: NOW }]);
    for (const shared of [id, later]) {
      await refused(say(c, shared), "CHAT_CLOSED");
      await refused(say(m, shared), "CHAT_CLOSED");
    }
    await refused(sendChatPhoto(c, later, { text: "", clientId: crypto.randomUUID() }, JPEG, { now: NOW }), "CHAT_CLOSED");
    expect(await readdir(absolutePath(`chat-photos/${later}`)).catch(() => [])).toEqual([]);
    expect(await say(c, withAnother)).toMatchObject({ from: "me" });
    expect(await say(m, ofAnother)).toMatchObject({ from: "me" });

    // What was written stays, and can still be reported.
    const mine = await readChat(c, id, null, { now: NOW });
    expect(mine).toMatchObject({ open: false, blockedByMe: true });
    expect(mine.messages.map((x) => x.text)).toEqual(["Gate no. 2", "Pay me directly"]);
    await reportChatMessage(c, id, { messageId: theirs.id, reason: "pay_outside" }, { now: NOW });
    // The technician: closed, and nothing that says why; no notification either.
    const seen = await readChat(m, id, null, { now: NOW });
    expect(seen.open).toBe(false);
    expect(seen).not.toHaveProperty("blockedByMe");
    expect(await chatUnread(m, id, { now: NOW })).toMatchObject({ open: false });
    expect((await db.select().from(notifications).where(eq(notifications.bookingId, id))).length).toBeLessThanOrEqual(noticesBefore.length);

    // Undone from the other booking: open again in both.
    expect(await block(c, later, false)).toEqual({ open: true, blockedByMe: false });
    expect(await rowsOf(c)).toEqual([]);
    expect(await say(m, id)).toMatchObject({ from: "me" });
    expect(await say(c, later)).toMatchObject({ from: "me" });
    expect(await readChat(c, id, null, { now: NOW })).not.toHaveProperty("blockedByMe");
  });

  it("the technician can block too; when both did, each undoes only their own", async () => {
    const [c, m] = [await customer(), await technician()];
    const id = await booking(c, m.userId);
    expect(await block(m, id)).toEqual({ open: false, blockedByMe: true });
    expect(await readChat(c, id, null, { now: NOW })).not.toHaveProperty("blockedByMe");
    // Undoing what the other side made changes nothing.
    expect(await block(c, id, false)).toEqual({ open: false, blockedByMe: false });
    expect(await block(c, id)).toEqual({ open: false, blockedByMe: true });
    expect((await rowsOf(c)).map((r) => r.blockedBy).sort()).toEqual(["customer", "technician"]);

    expect(await block(m, id, false)).toEqual({ open: false, blockedByMe: false });
    await refused(say(m, id), "CHAT_CLOSED");
    expect(await block(c, id, false)).toEqual({ open: true, blockedByMe: false });
    expect(await say(m, id)).toMatchObject({ from: "me" });
  });

  it("twice, or two at once, stores one, and the first stays", async () => {
    const [c, m] = [await customer(), await technician()];
    const [first, second] = [await booking(c, m.userId), await booking(c, m.userId)];
    await Promise.all([block(c, first), block(c, first)]);
    const [row] = await rowsOf(c);
    expect(await block(c, second, true, at(1000))).toEqual({ open: false, blockedByMe: true });
    expect(await rowsOf(c)).toEqual([row]);
  });

  it("only the booking's own two; the customer only the technician their page shows; bad input", async () => {
    const [c, m, before] = [await customer(), await technician(), await technician()];
    const id = await booking(c, m.userId);
    const input = { blocked: true, assignedAt: ASSIGNED_AT.getTime() };
    await refused(setChatBlock(await customer(), id, input), "NOT_FOUND");
    await refused(setChatBlock(before, id, input), "NOT_FOUND"); // had it once, not now
    await refused(setChatBlock(desk, id, input), "NOT_FOUND");
    await refused(setChatBlock(c, uuidv7(), input), "NOT_FOUND");
    // Reassigned since the page was opened: not the new one, whom they haven't dealt with.
    await refused(setChatBlock(c, id, { ...input, assignedAt: ASSIGNED_AT.getTime() - 5000 }), "NOT_FOUND");
    await refused(setChatBlock(c, id, { ...input, assignedAt: null }), "NOT_FOUND");
    // Nobody assigned any more, though the customer still reads the chat.
    await say(c, id);
    await db.update(bookings).set({ mechanicId: null, status: "pending", assignedAt: null }).where(eq(bookings.id, id));
    await refused(setChatBlock(c, id, { ...input, assignedAt: null }), "NOT_FOUND");
    for (const bad of [null, { blocked: true }, { blocked: "yes", assignedAt: null }]) await refused(setChatBlock(c, id, bad), "VALIDATION");
    expect(await rowsOf(c)).toEqual([]);
  });

  it("also once the chat has closed: the customer at any time, the technician for 7 days", async () => {
    const [c, m] = [await customer(), await technician()];
    const recent = await booking(c, m.userId, { status: "completed", completedAt: at(-CHAT_AFTER_END_MS - HOUR) });
    expect(await block(m, recent)).toEqual({ open: false, blockedByMe: true });
    expect(await block(m, recent, false)).toEqual({ open: false, blockedByMe: false });
    const old = await booking(c, m.userId, { status: "completed", completedAt: at(-CHAT_TECH_READ_MS - HOUR) });
    await refused(block(m, old), "NOT_FOUND");
    expect(await block(c, old)).toEqual({ open: false, blockedByMe: true });
  });
});

describe("the Chat button", () => {
  it("stays for the one who blocked, to undo it there; the other side's goes when nothing was written", async () => {
    const [c, m] = [await customer(), await technician()];
    const id = await booking(c, m.userId);
    await block(c, id);
    expect(await chatBadge(c, id, { now: NOW })).toEqual({ open: false, unread: 0 });
    expect(await chatBadge(m, id, { now: NOW })).toBeNull();
    // Over: only the block would keep it there, and there is nothing left to open.
    await db.update(bookings).set({ status: "completed", completedAt: NOW }).where(eq(bookings.id, id));
    expect(await chatBadge(c, id, { now: at(CHAT_AFTER_END_MS + HOUR) })).toBeNull();
  });
});

describe("the profile's list", () => {
  it("whom I blocked, newest first, by first name and booking; Unblock is only for one's own", async () => {
    const c = await customer();
    const [raju, nameless] = [await technician("Raju Kumar"), await technician(null)];
    const [one, two] = [await booking(c, raju.userId), await booking(c, nameless.userId)];
    await block(c, one, true, at(-2000));
    await block(c, two, true, at(-1000));
    await block(raju, one);

    const list = await listOwnChatBlocks(c);
    expect(list).toEqual([
      { id: expect.any(String), name: null, bookingCode: await codeOf(two), at: at(-1000) },
      { id: expect.any(String), name: "Raju", bookingCode: await codeOf(one), at: at(-2000) },
    ]);
    expect(await listOwnChatBlocks(raju)).toEqual([{ id: expect.any(String), name: "Sita", bookingCode: await codeOf(one), at: NOW }]);
    expect(await listOwnChatBlocks(nameless)).toEqual([]);

    // Not somebody else's, not nonsense; again changes nothing.
    await removeOwnChatBlock(raju, list[1]!.id);
    await removeOwnChatBlock(c, "x' OR 1=1");
    await removeOwnChatBlock(c, undefined);
    expect(await rowsOf(c)).toHaveLength(3);
    await removeOwnChatBlock(c, list[1]!.id);
    await removeOwnChatBlock(c, list[1]!.id);
    expect((await rowsOf(c)).map((r) => [r.mechanicId, r.blockedBy])).toEqual([
      [nameless.userId, "customer"],
      [raju.userId, "technician"],
    ]);
  });
});

describe("staff", () => {
  it("see who blocked whom on the pair's bookings, and what was blocked in this one", async () => {
    const [c, m, next] = [await customer(), await technician("Raju Kumar"), await technician("Mohan Lal")];
    const [first, second] = [await booking(c, m.userId), await booking(c, m.userId)];
    await block(c, first, true, at(-2000));
    await block(m, second, true, at(-1000));
    const forStaff = async (id: string, staff = desk) => chatBlocksForStaff(staff, await getBookingForAdmin(desk, id));
    const byCustomer = { id: expect.any(String), by: "customer", technician: "Raju Kumar", at: at(-2000) };
    const byTechnician = { id: expect.any(String), by: "technician", technician: "Raju Kumar", at: at(-1000) };
    // The booking it was made in, unless it is this one.
    expect(await forStaff(first)).toEqual([{ ...byCustomer, bookingCode: null }, { ...byTechnician, bookingCode: await codeOf(second) }]);
    expect(await forStaff(second)).toEqual([{ ...byCustomer, bookingCode: await codeOf(first) }, { ...byTechnician, bookingCode: null }]);

    // Given to another technician, or to nobody: what was blocked here is still worth knowing.
    await db.update(bookings).set({ mechanicId: next.userId }).where(eq(bookings.id, first));
    expect(await forStaff(first)).toEqual([{ ...byCustomer, bookingCode: null }]);
    await db.update(bookings).set({ mechanicId: null, status: "pending" }).where(eq(bookings.id, first));
    expect(await forStaff(first)).toEqual([{ ...byCustomer, bookingCode: null }]);
    expect(await forStaff(await booking(await customer(), m.userId))).toEqual([]);

    const patna = await createTestStaff("ops_agent", ["Patna"]);
    users.push(patna.userId);
    await refused(forStaff(first, patna), "FORBIDDEN");
    await refused(forStaff(first, c), "FORBIDDEN");
  });

  it("assign them together only with a reason; the list marks the pair and puts it below the free ones", async () => {
    const c = await customer();
    // The name puts the blocked one first, all else being equal.
    const [blocked, free] = [await technician("Aaa Kumar"), await technician("Zzz Kumar")];
    await block(blocked, await booking(c, blocked.userId));
    const id = await booking(c, null);
    const list = (await listAssignableMechanics(desk, id)).filter((x) => x.id === blocked.userId || x.id === free.userId);
    expect(list.map((x) => [x.fullName, x.hasSkill, x.busy, x.offSchedule, x.chatBlocked])).toEqual([
      ["Zzz Kumar", true, false, false, false],
      ["Aaa Kumar", true, false, false, true],
    ]);
    // For another customer there is nothing between them.
    expect((await listAssignableMechanics(desk, await booking(await customer(), null))).find((x) => x.id === blocked.userId)).toMatchObject({ chatBlocked: false });

    await refused(adminAssign(desk, id, { mechanicId: blocked.userId }), "PAIR_BLOCKED");
    expect(await adminAssign(desk, id, { mechanicId: blocked.userId, overrideReason: "Only AC technician in town" })).toMatchObject({ status: "assigned", mechanicId: blocked.userId });
    // Assigned, and the chat still closed.
    await refused(say(c, id), "CHAT_CLOSED");
  });
});
