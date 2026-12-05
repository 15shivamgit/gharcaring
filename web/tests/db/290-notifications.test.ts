import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookings, notifications, pushSubscriptions } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import {
  MARK_READ_MAX,
  MAX_PUSH_SUBSCRIPTIONS,
  NOTIFICATIONS_LIMIT,
  countOwnUnread,
  deleteOwnPushSubscription,
  listOwnNotifications,
  markOwnNotificationsRead,
  saveOwnPushSubscription,
} from "@/lib/data/notifications";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P6-T01 (03-data-model §3 / §3a): each user reads and marks only their own notifications and
// saves or removes only their own push subscriptions; a notification row is also its push's outbox.

const db = requireDb();
const created: string[] = [];

let c: Actor; // a customer
let stranger: Actor; // another customer
let m: Actor; // a mechanic
let bookingId: string;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** Inserts a notification the way the P6-T03 services will (only the outbox defaults left out). */
async function notify(userId: string, { minutesAgo = 0, read = false, type = "booking_assigned" } = {}) {
  const id = uuidv7();
  await db.insert(notifications).values({
    id,
    userId,
    type,
    titleKey: `notifications.${type}.title`,
    bodyKey: `notifications.${type}.body`,
    params: { name: "Ravi", appliance: "AC" },
    bookingId: userId === c.userId ? bookingId : null,
    readAt: read ? new Date(Date.now() - 60_000) : null,
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
  });
  return id;
}

/** base64url of n random-looking bytes, as a browser gives it (no padding). */
const b64 = (bytes: number) => Buffer.from(Array.from({ length: bytes }, (_, i) => (i * 37 + bytes) % 256)).toString("base64url");
const KEYS = { p256dh: b64(65), auth: b64(16) };
const fcm = (n: number | string) => `https://fcm.googleapis.com/fcm/send/test-${n}-${uuidv7()}`;
const sub = (endpoint: string, app: "customer" | "partner" = "customer") => ({ endpoint, expirationTime: null, keys: KEYS, app });
const subsOf = (userId: string) =>
  db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).orderBy(asc(pushSubscriptions.createdAt), asc(pushSubscriptions.id));
const byEndpoint = async (endpoint: string) => (await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)))[0];

beforeAll(async () => {
  await seedCatalog(db);
  const acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  c = await createTestUser("customer");
  stranger = await createTestUser("customer");
  m = await createTestMechanic("approved", [acId]);
  created.push(c.userId, stranger.userId, m.userId);
  bookingId = uuidv7();
  await db.insert(bookings).values({
    id: bookingId,
    code: `T${bookingId.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    categoryId: acId,
    status: "pending",
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: addDays(todayIST(), 1),
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: c.userId,
    flags: [],
  });
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("notifications", () => {
  let older: string, newer: string, readOne: string, strangers: string;

  beforeAll(async () => {
    older = await notify(c.userId, { minutesAgo: 30 });
    readOne = await notify(c.userId, { minutesAgo: 20, read: true, type: "booking_created" });
    newer = await notify(c.userId, { minutesAgo: 1, type: "journey_started" });
    strangers = await notify(stranger.userId);
  });

  it("a new row is a pending push: no tries yet", async () => {
    const [row] = await db.select().from(notifications).where(eq(notifications.id, older));
    expect(row).toMatchObject({ pushStatus: "pending", pushAttempts: 0, pushTriedAt: null, readAt: null });
  });

  it("the owner lists their own, newest first, with keys and params to render", async () => {
    const list = await listOwnNotifications(c);
    expect(list.map((n) => n.id)).toEqual([newer, readOne, older]);
    expect(list[0]).toEqual({
      id: newer,
      type: "journey_started",
      titleKey: "notifications.journey_started.title",
      bodyKey: "notifications.journey_started.body",
      params: { name: "Ravi", appliance: "AC" },
      bookingId,
      readAt: null,
      createdAt: expect.any(Date),
    });
    expect((await listOwnNotifications(stranger)).map((n) => n.id)).toEqual([strangers]);
    expect(await listOwnNotifications(m)).toEqual([]);
  });

  it("the list is capped (and a bad limit can't widen it)", async () => {
    expect((await listOwnNotifications(c, { limit: 2 })).map((n) => n.id)).toEqual([newer, readOne]);
    expect(await listOwnNotifications(c, { limit: 0 })).toHaveLength(1);
    const many = await Promise.all(Array.from({ length: NOTIFICATIONS_LIMIT + 1 }, (_, i) => notify(m.userId, { minutesAgo: i + 1 })));
    const list = await listOwnNotifications(m, { limit: 10_000 });
    expect(list).toHaveLength(NOTIFICATIONS_LIMIT);
    expect(list[0]!.id).toBe(many[0]);
    expect(list.map((n) => n.id)).not.toContain(many[NOTIFICATIONS_LIMIT]);
  });

  it("the unread count is the owner's unread ones", async () => {
    expect(await countOwnUnread(c)).toBe(2);
    expect(await countOwnUnread(stranger)).toBe(1);
  });

  it("marking read: only own unread ones change; someone else's id is skipped", async () => {
    expect(await markOwnNotificationsRead(c, [older, strangers, readOne])).toBe(1);
    expect(await countOwnUnread(c)).toBe(1);
    expect(await countOwnUnread(stranger)).toBe(1);
    expect(await markOwnNotificationsRead(c, [])).toBe(0);
  });

  it("an already read one keeps its first read time", async () => {
    const [before] = await db.select({ readAt: notifications.readAt }).from(notifications).where(eq(notifications.id, readOne));
    await markOwnNotificationsRead(c);
    const [after] = await db.select({ readAt: notifications.readAt }).from(notifications).where(eq(notifications.id, readOne));
    expect(after!.readAt).toEqual(before!.readAt);
  });

  it("'Mark all read' marks every own unread one, nobody else's", async () => {
    await notify(c.userId);
    await notify(c.userId);
    expect(await markOwnNotificationsRead(c)).toBe(2);
    expect(await countOwnUnread(c)).toBe(0);
    expect(await countOwnUnread(stranger)).toBe(1);
    expect(await markOwnNotificationsRead(c)).toBe(0);
  });

  it("bad ids are a validation error", async () => {
    await rejects(markOwnNotificationsRead(c, "all"), "VALIDATION");
    await rejects(markOwnNotificationsRead(c, ["short"]), "VALIDATION");
    await rejects(markOwnNotificationsRead(c, Array.from({ length: MARK_READ_MAX + 1 }, () => uuidv7())), "VALIDATION");
  });

  it("a notification's booking must exist", async () => {
    await expect(
      db.insert(notifications).values({ id: uuidv7(), userId: c.userId, type: "x", titleKey: "a", bodyKey: "b", params: {}, bookingId: uuidv7() }),
    ).rejects.toThrow();
  });
});

describe("push subscriptions", () => {
  it("saves the browser's subscription with its app and device; keys stored without padding", async () => {
    const endpoint = fcm("save");
    await saveOwnPushSubscription(c, { ...sub(endpoint), keys: { p256dh: `${KEYS.p256dh}=`, auth: `${KEYS.auth}==` } }, { userAgent: "  Mozilla/5.0 (Linux; Android 14)  " });
    expect(await byEndpoint(endpoint)).toMatchObject({
      userId: c.userId,
      p256dh: KEYS.p256dh,
      auth: KEYS.auth,
      app: "customer",
      userAgent: "Mozilla/5.0 (Linux; Android 14)",
      lastUsedAt: null,
    });
  });

  it("saving the same endpoint again updates the one row (fresh keys, app, device)", async () => {
    const endpoint = fcm("again");
    await saveOwnPushSubscription(m, sub(endpoint, "partner"), { userAgent: "A" });
    const first = await byEndpoint(endpoint);
    const freshKeys = { p256dh: b64(65).replace(/^./, "B"), auth: b64(16).replace(/^./, "C") };
    await saveOwnPushSubscription(m, { ...sub(endpoint, "partner"), keys: freshKeys });
    const rows = (await subsOf(m.userId)).filter((r) => r.endpoint === endpoint);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first!.id, ...freshKeys, userAgent: null });
  });

  it("an endpoint saved by someone else moves to the new user (one phone, one signed-in user)", async () => {
    const endpoint = fcm("phone");
    await saveOwnPushSubscription(stranger, sub(endpoint));
    await saveOwnPushSubscription(c, sub(endpoint));
    expect((await byEndpoint(endpoint))!.userId).toBe(c.userId);
    expect((await subsOf(stranger.userId)).map((r) => r.endpoint)).not.toContain(endpoint);
  });

  it("a long user agent is cut to the column, by characters", async () => {
    const endpoint = fcm("ua");
    await saveOwnPushSubscription(c, sub(endpoint), { userAgent: `${"x".repeat(254)}😀😀` });
    expect((await byEndpoint(endpoint))!.userAgent).toBe(`${"x".repeat(254)}😀`);
  });

  it.each([
    ["http", { endpoint: "http://fcm.googleapis.com/fcm/send/x" }],
    ["another host (SSRF guard)", { endpoint: "https://evil.example/fcm.googleapis.com" }],
    ["a look-alike host", { endpoint: "https://fcm.googleapis.com.evil.example/x" }],
    ["an internal address", { endpoint: "https://127.0.0.1/push" }],
    ["a short key", { keys: { p256dh: b64(64), auth: KEYS.auth } }],
    ["a non-base64url secret", { keys: { p256dh: KEYS.p256dh, auth: `${KEYS.auth.slice(1)}+` } }],
    ["an unknown app", { app: "admin" }],
  ])("refuses %s", async (_name, over) => {
    await rejects(saveOwnPushSubscription(c, { ...sub(fcm("bad")), ...over }), "VALIDATION");
  });

  it(`keeps the ${MAX_PUSH_SUBSCRIPTIONS} most recently saved per user`, async () => {
    const u = await createTestUser("customer");
    created.push(u.userId);
    const endpoints = Array.from({ length: MAX_PUSH_SUBSCRIPTIONS }, (_, i) => fcm(`cap-${i}`));
    for (const e of endpoints) await saveOwnPushSubscription(u, sub(e));
    // Spread their save times a minute apart: endpoints[0] the oldest.
    for (const [i, e] of endpoints.entries()) {
      await db
        .update(pushSubscriptions)
        .set({ updatedAt: new Date(Date.now() - (MAX_PUSH_SUBSCRIPTIONS - i) * 60_000) })
        .where(eq(pushSubscriptions.endpoint, e));
    }

    // endpoints[0] saved again (the app opened on that phone): now the newest.
    await saveOwnPushSubscription(u, sub(endpoints[0]!));
    const extra = fcm("cap-new");
    await saveOwnPushSubscription(u, sub(extra));
    const kept = (await subsOf(u.userId)).map((r) => r.endpoint);
    expect(kept).toHaveLength(MAX_PUSH_SUBSCRIPTIONS);
    expect(kept).toContain(endpoints[0]);
    expect(kept).toContain(extra);
    expect(kept).not.toContain(endpoints[1]); // the least recently saved went
  });

  it("removing: only the caller's own endpoint", async () => {
    const endpoint = fcm("remove");
    await saveOwnPushSubscription(c, sub(endpoint));
    expect(await deleteOwnPushSubscription(stranger, endpoint)).toBe(false);
    expect(await byEndpoint(endpoint)).toBeDefined();
    expect(await deleteOwnPushSubscription(c, endpoint)).toBe(true);
    expect(await byEndpoint(endpoint)).toBeUndefined();
    expect(await deleteOwnPushSubscription(c, endpoint)).toBe(false);
    await rejects(deleteOwnPushSubscription(c, ""), "VALIDATION");
    await rejects(deleteOwnPushSubscription(c, { endpoint }), "VALIDATION");
  });
});
