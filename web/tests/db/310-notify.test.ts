import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingOffers, bookingOtps, bookings, mechanicLocations, mechanics, notifications, profiles, pushSubscriptions } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays, slotStart } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { saveOwnPushSubscription } from "@/lib/data/notifications";
import { cancelBooking, createBooking, rescheduleBooking } from "@/lib/services/bookings";
import { adminAssign, adminUnassign } from "@/lib/services/admin-bookings";
import { advanceDispatch, respondOffer } from "@/lib/services/dispatch";
import { completeJob, markArrived, respondEstimate, startJourney, submitEstimate, verifyStartOtp } from "@/lib/services/jobs";
import { alertUnassignedBookings } from "@/lib/services/alerts";
import { setStaleMechanicsOffline, STALE_ONLINE_MS } from "@/lib/services/locations";
import { MAX_PUSH_ATTEMPTS, RETRY_GAP_MS, queueNotifications, retryPendingPushes, sendNotificationPushes } from "@/lib/services/notify";
import { readVapidKeys } from "@/lib/push/vapid";
import { LONG_TTL_S } from "@/lib/notifications/catalog";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P6-T03: each booking event writes its recipients' notifications in the same transaction
// (06 §13), the push goes after commit, and the cron retries what failed (05 §5).

const db = requireDb();
const users: string[] = [];
const PIN = { lat: 25.31, lng: 86.14 };
const KM = 1 / 111.045;
const DAY = addDays(todayIST(), 1);
const MIN = 60_000;

let acId: string;
let fee: number;
let c: Actor; // customer (English)
let m: Actor; // technician "Ravi Kumar" (Hindi)
let m2: Actor; // another technician
let admin: Actor;

// ── Push fakes (as in 300-push) ──────────────────────────────────────────────

function pair() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const d = ecdh.getPrivateKey();
  return { pub: ecdh.getPublicKey().toString("base64url"), priv: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString("base64url") };
}
const server = pair();
const VAPID = { VAPID_PUBLIC_KEY: server.pub, VAPID_PRIVATE_KEY: server.priv, VAPID_SUBJECT: "mailto:support@gharcare.example" };
const keys = readVapidKeys(VAPID)!;
const browser = pair();
const AUTH = Buffer.alloc(16, 7).toString("base64url");
let n = 0;

function decrypt(body: Uint8Array): { notification: { title: string; body: string; navigate: string; lang: string; tag: string } } {
  const message = Buffer.from(body);
  const salt = message.subarray(0, 16);
  const asPublic = message.subarray(21, 86);
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(Buffer.from(browser.priv, "base64url"));
  const uaPublic = Buffer.from(browser.pub, "base64url");
  const ikm = Buffer.from(hkdfSync("sha256", ua.computeSecret(asPublic), Buffer.from(AUTH, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const data = message.subarray(86);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(data.subarray(data.length - 16));
  const padded = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  return JSON.parse(padded.subarray(0, -1).toString("utf8"));
}

async function subscribe(actor: Actor) {
  const endpoint = `https://fcm.googleapis.com/fcm/send/notify-${++n}-${Date.now()}`;
  await saveOwnPushSubscription(actor, { endpoint, keys: { p256dh: browser.pub, auth: AUTH }, app: actor.role === "mechanic" ? "partner" : "customer" });
  return endpoint;
}
type Call = [string, RequestInit];
const answer = (status: number) => vi.fn(async (..._args: unknown[]) => new Response(null, { status }));
const sentTo = (fetchImpl: ReturnType<typeof answer>) => fetchImpl.mock.calls as unknown as Call[];

// ── Bookings and rows ────────────────────────────────────────────────────────

async function bookingAt(status: BookingStatus, mechanicId: string | null, extra: Partial<typeof bookings.$inferInsert> = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `N${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    lat: PIN.lat,
    lng: PIN.lng,
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    totalDuePaise: fee,
    createdBy: admin.userId, // assisted: keeps the customer under the daily limit for createBooking below
    flags: [],
    ...extra,
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

const who = (userId: string) => (userId === c.userId ? "customer" : userId === m.userId ? "m" : userId === m2.userId ? "m2" : userId === admin.userId ? "admin" : "other");
const rowsOf = (where: ReturnType<typeof eq>) =>
  db
    .select({
      id: notifications.id,
      userId: notifications.userId,
      type: notifications.type,
      titleKey: notifications.titleKey,
      params: notifications.params,
      bookingId: notifications.bookingId,
      status: notifications.pushStatus,
      attempts: notifications.pushAttempts,
    })
    .from(notifications)
    .where(where)
    .orderBy(notifications.createdAt, notifications.id);
/** "who:type" of a booking's notifications (admins other than ours left out), sorted. */
const said = async (bookingId: string) =>
  (await rowsOf(eq(notifications.bookingId, bookingId)))
    .map((r) => `${who(r.userId)}:${r.type}`)
    .filter((s) => !s.startsWith("other:"))
    .sort();
const row = async (id: string) => (await db.select().from(notifications).where(eq(notifications.id, id)))[0]!;

async function queue(userId: string, type: Parameters<typeof queueNotifications>[1][number]["type"], { bookingId = null as string | null, params = {}, at = new Date() } = {}) {
  const [id] = await db.transaction((tx) => queueNotifications(tx, [{ userId, type, bookingId, params }], at));
  return id!;
}

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  c = await createTestUser("customer");
  m = await createTestMechanic("approved", [acId]);
  m2 = await createTestMechanic("approved", [acId]);
  admin = await createTestUser("admin");
  users.push(c.userId, m.userId, m2.userId, admin.userId);
  await db.update(profiles).set({ fullName: "Ravi Kumar", preferredLocale: "hi" }).where(eq(profiles.id, m.userId));
  await db.update(profiles).set({ fullName: "Asha Devi" }).where(eq(profiles.id, c.userId));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await db.update(mechanics).set({ isOnline: false, onlineSince: null }).where(inArray(mechanics.id, [m.userId, m2.userId]));
  await db.delete(mechanicLocations).where(inArray(mechanicLocations.mechanicId, [m.userId, m2.userId]));
  await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.userId, users));
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

// ── Rules, through the real services ─────────────────────────────────────────

describe("who is told (06 §13)", () => {
  it("the visit: on the way, arrived, estimate, approved, done — each to the other party only", async () => {
    const id = await bookingAt("assigned", m.userId);
    const now = slotStart(DAY, "09_12");
    await startJourney(m, id, { now });
    await markArrived(m, id, PIN, { now });
    await verifyStartOtp(m, id, "4826", { now });
    const est = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Gas refill", amountPaise: 150000 }], note: null }, { now });
    await respondEstimate(c, est.estimateId, true, null, { now });
    await completeJob(m, id, "cash", fee + 150000, undefined, { now });

    expect(await said(id)).toEqual(
      ["customer:journey_started", "customer:technician_arrived", "customer:estimate_ready", "m:estimate_approved", "customer:job_completed"].sort(),
    );
    const rows = await rowsOf(eq(notifications.bookingId, id));
    const ready = rows.find((r) => r.type === "estimate_ready")!;
    expect(ready).toMatchObject({ titleKey: "notifications.estimate_ready.title", status: "skipped", attempts: 1 }); // push is off in test:db
    expect(ready.params).toMatchObject({ amountPaise: 150000, name: "Ravi Kumar", service_en: "AC Repair", date: DAY, slot: "09_12", area: "Ulao" });
    expect(rows.find((r) => r.type === "job_completed")!.params.amountPaise).toBe(fee + 150000);
    // How far the technician was from the pin stays with the booking's event (P8-T19).
    expect(rows.find((r) => r.type === "technician_arrived")!.params).not.toHaveProperty("distance");
  });

  it("a rejected estimate tells the technician what to collect", async () => {
    const id = await bookingAt("inspecting", m.userId);
    const est = await submitEstimate(m, id, { items: [{ kind: "labour", name: "Compressor", amountPaise: 900000 }], note: null });
    await respondEstimate(c, est.estimateId, false, "Too costly");
    const rejected = (await rowsOf(eq(notifications.bookingId, id))).find((r) => r.type === "estimate_rejected")!;
    expect(who(rejected.userId)).toBe("m");
    expect(rejected.params.amountPaise).toBe(fee);
  });

  it("staff assign, reassign and unassign: customer, new and previous technician", async () => {
    const id = await bookingAt("pending", null, { lat: null, lng: null });
    await adminAssign(admin, id, { mechanicId: m.userId });
    expect(await said(id)).toEqual(["customer:booking_assigned", "m:job_assigned"]);
    await adminAssign(admin, id, { mechanicId: m2.userId });
    expect(await said(id)).toEqual(["customer:booking_assigned", "customer:booking_assigned", "m2:job_assigned", "m:job_assigned", "m:job_removed"]);
    const latest = (await rowsOf(and(eq(notifications.bookingId, id), eq(notifications.userId, c.userId))!)).at(-1)!;
    expect(latest.params).not.toHaveProperty("name"); // m2 has no name on file: "your technician"
    await adminUnassign(admin, id, "Phone off");
    expect((await said(id)).filter((s) => s === "m2:job_removed")).toHaveLength(1);
  });

  it("reschedule tells the assigned technician; cancel: by the customer → the technician only, by staff → both", async () => {
    const a = await bookingAt("assigned", m.userId);
    await rescheduleBooking(c, a, { scheduledDate: addDays(DAY, 1), timeSlot: "12_15" });
    await cancelBooking(c, a, "Not needed");
    expect(await said(a)).toEqual(["m:job_cancelled", "m:job_rescheduled"]);
    expect((await rowsOf(eq(notifications.bookingId, a))).find((r) => r.type === "job_rescheduled")!.params).toMatchObject({ date: addDays(DAY, 1), slot: "12_15" });

    const b = await bookingAt("assigned", m.userId);
    await cancelBooking(admin, b, "Duplicate booking");
    expect(await said(b)).toEqual(["customer:booking_cancelled", "m:job_cancelled"]);
    const p = await bookingAt("pending", null, { lat: null, lng: null });
    await cancelBooking(c, p, null);
    expect(await said(p)).toEqual([]);
  });

  it("the 5th wrong start code alerts every admin, once", async () => {
    const id = await bookingAt("arrived", m.userId);
    for (let i = 0; i < 5; i++) await expect(verifyStartOtp(m, id, "0000")).rejects.toThrow();
    await expect(verifyStartOtp(m, id, "0000")).rejects.toThrow();
    expect(await said(id)).toEqual(["admin:otp_locked"]);
    const [alert] = (await rowsOf(eq(notifications.bookingId, id))).filter((r) => r.userId === admin.userId);
    expect(alert!.params.attempts).toBe(5);
  });

  it("dispatch: a new booking is confirmed; the offer goes to that technician with its seconds; accepting tells the customer", async () => {
    await db.update(mechanics).set({ isOnline: true, onlineSince: new Date() }).where(eq(mechanics.id, m.userId));
    await db.insert(mechanicLocations).values({ mechanicId: m.userId, lat: PIN.lat + 1.2 * KM, lng: PIN.lng, updatedAt: new Date() });
    const address = await createAddress(c, { label: "Home", line1: "Ward 4", area: "Barauni", city: "Begusarai", pincode: "851112", ...PIN });
    const { id } = await createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: DAY, timeSlot: "15_18", issueTags: ["Not cooling"] });
    if (!(await db.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, id))).length) await advanceDispatch(id);
    const [offer] = await db.select().from(bookingOffers).where(eq(bookingOffers.bookingId, id));
    expect(offer?.mechanicId).toBe(m.userId);
    expect(await said(id)).toEqual(["customer:booking_created", "m:offer_sent"]);
    const sent = (await rowsOf(eq(notifications.bookingId, id))).find((r) => r.type === "offer_sent")!;
    expect(sent.params).toMatchObject({ seconds: expect.any(Number), distance: expect.stringMatching(/^1\.\d km$/) });

    await respondOffer(m, offer!.id, true);
    expect(await said(id)).toEqual(["customer:booking_assigned", "customer:booking_created", "m:offer_sent"]);
  });

  it("the unassigned-alert cron tells every admin", async () => {
    const id = await bookingAt("pending", null, { lat: null, lng: null, createdAt: new Date(Date.now() - 30 * MIN) });
    // Up to 200 per run, oldest first: older leftovers in a dev database may come first.
    for (let i = 0; i < 20 && (await said(id)).length === 0; i++) await alertUnassignedBookings();
    expect(await said(id)).toEqual(["admin:booking_needs_staff"]);
    expect((await rowsOf(eq(notifications.bookingId, id)))[0]!.params.minutes).toBeGreaterThanOrEqual(30);
  });

  it("set offline by the stale job: one notification, no booking; a fresh fix keeps them online", async () => {
    const now = new Date();
    const old = new Date(now.getTime() - STALE_ONLINE_MS - MIN);
    await db.update(mechanics).set({ isOnline: true, onlineSince: old }).where(inArray(mechanics.id, [m.userId, m2.userId]));
    await db.insert(mechanicLocations).values({ mechanicId: m2.userId, lat: PIN.lat, lng: PIN.lng, updatedAt: now });
    await setStaleMechanicsOffline({ now });
    const mine = await rowsOf(and(eq(notifications.type, "set_offline"), inArray(notifications.userId, [m.userId, m2.userId]), isNull(notifications.bookingId))!);
    expect(mine.map((r) => who(r.userId))).toEqual(["m"]);
    const [m2Row] = await db.select({ online: mechanics.isOnline }).from(mechanics).where(eq(mechanics.id, m2.userId));
    expect(m2Row!.online).toBe(true);
    await setStaleMechanicsOffline({ now }); // twice: nothing new
    expect(await rowsOf(and(eq(notifications.type, "set_offline"), eq(notifications.userId, m.userId))!)).toHaveLength(1);
  });
});

// ── Sending ──────────────────────────────────────────────────────────────────

describe("the push", () => {
  it("after commit, in the recipient's language, to the job page; like a phone decrypts it", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", VAPID.VAPID_PUBLIC_KEY);
    vi.stubEnv("VAPID_PRIVATE_KEY", VAPID.VAPID_PRIVATE_KEY);
    vi.stubEnv("VAPID_SUBJECT", VAPID.VAPID_SUBJECT);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://gharcare.example");
    const fetchImpl = answer(201);
    vi.stubGlobal("fetch", fetchImpl);
    const endpoint = await subscribe(m);

    const id = await bookingAt("pending", null, { lat: null, lng: null, timeSlot: "12_15" }); // m is busy at 09_12
    await adminAssign(admin, id, { mechanicId: m.userId }); // no request scope here: sent before it returns
    const calls = sentTo(fetchImpl).filter(([url]) => url === endpoint);
    expect(calls).toHaveLength(1);
    const [, init] = calls[0]!;
    const headers = init.headers as Record<string, string>;
    expect(headers.Urgency).toBe("normal");
    expect(Number(headers.TTL)).toBeGreaterThan(LONG_TTL_S - 60);
    expect(headers.Topic).toBe(id.replaceAll("-", ""));
    const { notification } = decrypt(init.body as Uint8Array);
    expect(notification).toMatchObject({ title: "काम पक्का हुआ", lang: "hi", navigate: `https://gharcare.example/hi/partner/jobs/${id}`, tag: id.replaceAll("-", "") });
    expect(notification.body).toContain("AC रिपेयर"); // the service's Hindi name
    const [mine] = (await rowsOf(eq(notifications.bookingId, id))).filter((r) => r.userId === m.userId);
    expect(mine).toMatchObject({ status: "sent", attempts: 1 });
    const [sub] = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
    expect(sub!.lastUsedAt).not.toBeNull();
  });

  it("an offer is urgent and lives only as long as the offer", async () => {
    await subscribe(m);
    const fetchImpl = answer(201);
    const id = await queue(m.userId, "offer_sent", { params: { seconds: 90, service_en: "AC Repair" } });
    await sendNotificationPushes([id], { keys, fetchImpl });
    const headers = sentTo(fetchImpl)[0]![1].headers as Record<string, string>;
    expect(headers.Urgency).toBe("high");
    expect(Number(headers.TTL)).toBeLessThanOrEqual(90);
    expect(Number(headers.TTL)).toBeGreaterThan(80);
  });

  it("a gone subscription is deleted and the row skipped; no subscription or no keys → skipped", async () => {
    const endpoint = await subscribe(c);
    const gone = await queue(c.userId, "booking_created");
    expect(await sendNotificationPushes([gone], { keys, fetchImpl: answer(410) })).toEqual({ sent: 0, failed: 0, skipped: 1 });
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint))).toHaveLength(0);
    expect((await row(gone)).pushStatus).toBe("skipped");

    const nobody = await queue(c.userId, "booking_created");
    const fetchImpl = answer(201);
    await sendNotificationPushes([nobody], { keys, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await row(nobody)).pushStatus).toBe("skipped");

    await subscribe(c);
    const off = await queue(c.userId, "booking_created");
    await sendNotificationPushes([off], { keys: null, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await row(off)).pushStatus).toBe("skipped");
  });

  it("two phones: one that works is enough; an unknown type is skipped; sending twice sends once", async () => {
    await subscribe(c);
    await subscribe(c);
    let first = true;
    const fetchImpl = vi.fn(async () => {
      const status = first ? 500 : 201;
      first = false;
      return new Response(null, { status });
    });
    const id = await queue(c.userId, "journey_started");
    const [a, b] = await Promise.all([sendNotificationPushes([id], { keys, fetchImpl }), sendNotificationPushes([id], { keys, fetchImpl })]);
    expect(fetchImpl).toHaveBeenCalledTimes(2); // one try, two phones
    expect(a.sent + b.sent).toBe(1);
    expect((await row(id)).pushStatus).toBe("sent");

    const [odd] = await db.transaction(async (tx) => {
      const rid = uuidv7();
      await tx.insert(notifications).values({ id: rid, userId: c.userId, type: "retired_type", titleKey: "x", bodyKey: "y", params: {} });
      return [rid];
    });
    await sendNotificationPushes([odd!], { keys, fetchImpl });
    expect((await row(odd!)).pushStatus).toBe("skipped");
    expect(await sendNotificationPushes([], { keys, fetchImpl })).toEqual({ sent: 0, failed: 0, skipped: 0 });
  });

  it("the cron: retries a failure after 2 min, leaves young rows to the inline send, skips what is past its TTL, stops at 5 tries", async () => {
    await subscribe(c);
    const t0 = new Date(Date.now() - 10 * MIN);
    const failing = await queue(c.userId, "estimate_ready", { at: t0 });
    expect(await sendNotificationPushes([failing], { keys, fetchImpl: answer(503), now: t0 })).toEqual({ sent: 0, failed: 1, skipped: 0 });
    expect(await row(failing)).toMatchObject({ pushStatus: "failed", pushAttempts: 1 });

    const fetchImpl = answer(201);
    await retryPendingPushes({ keys, fetchImpl, now: new Date(t0.getTime() + RETRY_GAP_MS - 1000) });
    expect((await row(failing)).pushStatus).toBe("failed"); // too soon

    const young = await queue(c.userId, "booking_created", { at: new Date(t0.getTime() + 3 * MIN - 30_000) });
    const expiredOffer = await queue(c.userId, "offer_sent", { params: { seconds: 90 }, at: t0 });
    const worn = await queue(c.userId, "job_completed", { at: t0 });
    await db.update(notifications).set({ pushStatus: "failed", pushAttempts: MAX_PUSH_ATTEMPTS }).where(eq(notifications.id, worn));

    await retryPendingPushes({ keys, fetchImpl, now: new Date(t0.getTime() + 3 * MIN) });
    expect(await row(failing)).toMatchObject({ pushStatus: "sent", pushAttempts: 2 });
    expect((await row(young)).pushStatus).toBe("pending");
    expect((await row(expiredOffer)).pushStatus).toBe("skipped");
    expect(await row(worn)).toMatchObject({ pushStatus: "failed", pushAttempts: MAX_PUSH_ATTEMPTS });
    await sendNotificationPushes([young], { keys, fetchImpl });
  });
});
