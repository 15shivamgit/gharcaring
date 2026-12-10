import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, bookings, broadcasts, mechanics, messageTemplates, notifications, profiles } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { saveOwnPushSubscription } from "@/lib/data/notifications";
import { activeTemplateOverrides, listActiveTemplates, listTemplateVersions } from "@/lib/data/message-templates";
import { estimateRecipients, listBroadcasts } from "@/lib/data/broadcasts";
import { queueNotifications, sendNotificationPushes } from "@/lib/services/notify";
import { resetTemplate, restoreTemplate, saveTemplate, sendTemplateTest } from "@/lib/services/message-templates";
import { cancelBroadcast, createBroadcast, runDueBroadcasts } from "@/lib/services/broadcasts";
import { withTxRetry } from "@/lib/db/retry";
import { readVapidKeys } from "@/lib/push/vapid";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T08 (09 §6.6): an edited notification text is used by the next push without a deploy
// (versions, restore, back to default, test push), and broadcasts reach the right audience at
// their time, with the daily limit, cancel and city scope.

const db = requireDb();
const users: string[] = [];
const CITY = `CM-${Math.random().toString(36).slice(2, 8)}`;
const OTHER = `${CITY}-x`;
const HOUR = 3_600_000;

let acId: string;
let owner: Actor; // super admin, all cities
let desk: Actor; // ops manager, CITY only
let finance: Actor; // no comms permissions

// ── Push fakes (as in 310-notify) ────────────────────────────────────────────

function pair() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const d = ecdh.getPrivateKey();
  return { pub: ecdh.getPublicKey().toString("base64url"), priv: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString("base64url") };
}
const server = pair();
const keys = readVapidKeys({ VAPID_PUBLIC_KEY: server.pub, VAPID_PRIVATE_KEY: server.priv, VAPID_SUBJECT: "mailto:support@gharcare.example" })!;
const browser = pair();
const AUTH = Buffer.alloc(16, 7).toString("base64url");
let n = 0;

type Shown = { notification: { title: string; body: string; navigate: string; lang: string } };
function decrypt(body: Uint8Array): Shown {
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
  const endpoint = `https://fcm.googleapis.com/fcm/send/comms-${++n}-${Date.now()}`;
  await saveOwnPushSubscription(actor, { endpoint, keys: { p256dh: browser.pub, auth: AUTH }, app: actor.role === "mechanic" ? "partner" : actor.role === "admin" ? "customer" : "customer" });
  return endpoint;
}
const answer = (status = 201) => vi.fn(async (..._args: unknown[]) => new Response(null, { status }));
const shown = (fetchImpl: ReturnType<typeof answer>) => (fetchImpl.mock.calls as unknown as [string, RequestInit][]).map(([, init]) => decrypt(init.body as Uint8Array).notification);

async function rejects(p: Promise<unknown>, code: ErrorCode, message?: string) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code && (message === undefined || e.message.includes(message)));
}

async function track<T extends Actor>(p: Promise<T>): Promise<T> {
  const a = await p;
  users.push(a.userId);
  return a;
}

const audits = (action: string, actor: Actor) =>
  db
    .select({ targetId: adminAuditLog.targetId, payload: adminAuditLog.payload })
    .from(adminAuditLog)
    .where(and(eq(adminAuditLog.action, action), eq(adminAuditLog.adminId, actor.userId)));

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await track(createTestStaff("super_admin"));
  desk = await track(createTestStaff("ops_manager", [CITY]));
  finance = await track(createTestStaff("finance"));
  // Start from the built-in texts for the types this file edits.
  await db.update(messageTemplates).set({ isActive: false }).where(inArray(messageTemplates.event, ["journey_started", "job_assigned"]));
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("notification templates", () => {
  const draft = { titleEn: "{name} is coming", titleHi: "{name} आ रहे हैं", bodyEn: "Booking {code}: be ready in 15 minutes.", bodyHi: "बुकिंग {code}: 15 मिनट में तैयार रहें।" };

  async function pushFor(customer: Actor) {
    const [id] = await withTxRetry(() =>
      db.transaction((tx) => queueNotifications(tx, [{ userId: customer.userId, type: "journey_started", params: { code: "GC-T1", name: "Suresh" } }], new Date(), { pushAfterCommit: false })),
    );
    const fetchImpl = answer();
    await sendNotificationPushes([id!], { keys, fetchImpl });
    return shown(fetchImpl)[0]!;
  }

  it("a saved edit is the next push's text, in the reader's language", async () => {
    const en = await track(createTestUser("customer"));
    const hi = await track(createTestUser("customer"));
    await db.update(profiles).set({ preferredLocale: "hi" }).where(eq(profiles.id, hi.userId));
    await subscribe(en);
    await subscribe(hi);

    expect((await pushFor(en)).title).toBe("Technician is on the way");
    const { version } = await saveTemplate(owner, "journey_started", { ...draft, note: "  Shorter  " });
    expect(await pushFor(en)).toMatchObject({ title: "Suresh is coming", body: "Booking GC-T1: be ready in 15 minutes." });
    expect(await pushFor(hi)).toMatchObject({ title: "Suresh आ रहे हैं", body: "बुकिंग GC-T1: 15 मिनट में तैयार रहें।", lang: "hi" });

    const [row] = await db.select().from(messageTemplates).where(and(eq(messageTemplates.event, "journey_started"), eq(messageTemplates.version, version)));
    expect(row).toMatchObject({ isActive: true, channel: "push", note: "Shorter", updatedBy: owner.userId, activeKey: "journey_started:push" });
    expect(row!.variables.sort()).toEqual(["code", "name"]);
    expect((await listActiveTemplates(owner)).get("journey_started")).toMatchObject({ version, titleEn: "{name} is coming" });
    expect((await audits("template.save", owner)).some((a) => a.payload && (a.payload as { version: number }).version === version)).toBe(true);
  });

  it("restore copies an old version; back to default turns them all off", async () => {
    const before = await listTemplateVersions(owner, "journey_started");
    const v1 = before.find((v) => v.isActive)!;
    const { version: v2 } = await saveTemplate(owner, "journey_started", { ...draft, titleEn: "On the way: {name}" });
    const { version: v3 } = await restoreTemplate(owner, "journey_started", v1.id);
    expect(v3).toBe(v2 + 1);
    const versions = await listTemplateVersions(owner, "journey_started");
    expect(versions[0]).toMatchObject({ version: v3, isActive: true, titleEn: v1.titleEn, note: `v${v1.version}` });
    expect(versions.filter((v) => v.isActive)).toHaveLength(1);
    expect((await activeTemplateOverrides()).get("journey_started")?.en?.title).toBe(v1.titleEn);

    await resetTemplate(owner, "journey_started");
    expect((await listTemplateVersions(owner, "journey_started")).some((v) => v.isActive)).toBe(false);
    expect((await activeTemplateOverrides()).has("journey_started")).toBe(false);
    expect((await audits("template.restore", owner)).length).toBeGreaterThan(0);
    expect((await audits("template.reset", owner)).map((a) => a.targetId)).toContain("journey_started");
    await rejects(restoreTemplate(owner, "journey_started", uuidv7()), "NOT_FOUND");
  });

  it("refuses unknown variables, broadcast types, bad input and staff without the permission", async () => {
    await rejects(saveTemplate(owner, "journey_started", { ...draft, bodyHi: "{code} {distance} {foo}" }), "TEMPLATE_UNKNOWN_VARIABLE", "{distance}, {foo}");
    // A booking notification may use the booking's own values; set_offline only its own (none).
    await saveTemplate(owner, "job_assigned", { titleEn: "Job {code}", titleHi: "जॉब {code}", bodyEn: "{service}, {when}, {area}, {amount}", bodyHi: "{name}" });
    await resetTemplate(owner, "job_assigned");
    await rejects(saveTemplate(owner, "set_offline", { ...draft, titleEn: "Offline" }), "TEMPLATE_UNKNOWN_VARIABLE", "{name}");
    await rejects(saveTemplate(owner, "broadcast_partner", draft), "NOT_FOUND");
    await rejects(saveTemplate(owner, "nope", draft), "NOT_FOUND");
    await rejects(saveTemplate(owner, "journey_started", { ...draft, titleHi: "   " }), "VALIDATION");
    await rejects(saveTemplate(owner, "journey_started", { ...draft, titleEn: "x".repeat(81) }), "VALIDATION");
    await rejects(saveTemplate(finance, "journey_started", draft), "FORBIDDEN");
    await expect(listTemplateVersions(finance, "journey_started")).rejects.toThrow(AppError);
    await expect(listActiveTemplates(finance)).rejects.toThrow(AppError);
  });

  it("send test to me: push off / no phone / sent with the sample values", async () => {
    const editor = await track(createTestStaff("content_editor"));
    expect(await sendTemplateTest(editor, "journey_started", draft, { keys: null })).toBe("push_off");
    expect(await sendTemplateTest(editor, "journey_started", draft, { keys })).toBe("no_phone");
    await subscribe(editor);
    const fetchImpl = answer();
    expect(await sendTemplateTest(editor, "journey_started", draft, { keys, fetchImpl })).toBe("sent");
    expect(shown(fetchImpl)[0]).toMatchObject({ title: "Suresh Paswan is coming", body: "Booking GC2612-00042: be ready in 15 minutes." });
    expect(await sendTemplateTest(editor, "journey_started", draft, { keys, fetchImpl: answer(500) })).toBe("failed");
    expect(await sendTemplateTest(editor, "journey_started", draft, { keys, fetchImpl: answer(410) })).toBe("no_phone");
    await rejects(sendTemplateTest(editor, "journey_started", { ...draft, titleEn: "{x}" }, { keys }), "TEMPLATE_UNKNOWN_VARIABLE");
    // Nothing was stored.
    expect((await listTemplateVersions(owner, "journey_started")).some((v) => v.isActive)).toBe(false);
  });
});

describe("broadcasts", () => {
  const NOW = new Date(Date.now() + 2 * HOUR);
  const message = { titleEn: "Training on Sunday", titleHi: "रविवार को ट्रेनिंग", bodyEn: "Come to the Begusarai hub at 10 am.", bodyHi: "सुबह 10 बजे बेगूसराय हब आएँ।", link: "/partner/jobs" };
  let acTech: Actor;
  let plainTech: Actor;

  async function tech(city: string, status: "approved" | "suspended", skills: string[]) {
    const t = await track(createTestMechanic(status, skills));
    await db.update(mechanics).set({ baseCity: city }).where(eq(mechanics.id, t.userId));
    return t;
  }

  beforeAll(async () => {
    acTech = await tech(CITY, "approved", [acId]);
    plainTech = await tech(CITY, "approved", []);
    await tech(CITY, "suspended", [acId]);
    await tech(OTHER, "approved", [acId]);
    await db.update(profiles).set({ preferredLocale: "hi" }).where(eq(profiles.id, acTech.userId));
  });

  it("estimates partners by city and skill; scoped staff must pick their cities", async () => {
    expect(await estimateRecipients(owner, { to: "partners", cities: [CITY] })).toBe(2);
    expect(await estimateRecipients(owner, { to: "partners", cities: [CITY], skills: [acId] })).toBe(1);
    expect(await estimateRecipients(owner, { to: "partners", cities: [CITY, OTHER], skills: [acId] })).toBe(2);
    expect(await estimateRecipients(desk, { to: "partners", cities: [] })).toBeNull();
    expect(await estimateRecipients(desk, { to: "partners", cities: [OTHER] })).toBeNull();
    expect(await estimateRecipients(desk, { to: "nobody" })).toBeNull();
    await expect(estimateRecipients(finance, { to: "partners" })).rejects.toThrow(AppError);

    await rejects(createBroadcast(desk, { to: "partners", ...message }), "CITY_REQUIRED");
    await rejects(createBroadcast(desk, { to: "partners", cities: [OTHER], ...message }), "FORBIDDEN");
    await rejects(createBroadcast(finance, { to: "partners", cities: [CITY], ...message }), "FORBIDDEN");
  });

  it("a scheduled broadcast to the city's partners goes at its time, once, in each reader's language", async () => {
    const sub = await subscribe(acTech);
    const at = new Date(NOW.getTime() + HOUR);
    const { id, scheduledAt } = await createBroadcast(desk, { to: "partners", cities: [CITY], ...message, sendAt: at.toISOString() }, { now: NOW });
    expect(scheduledAt).toEqual(at);

    const early = await runDueBroadcasts({ now: new Date(at.getTime() - 60_000), keys, fetchImpl: answer() });
    expect(early.sent).toBe(0);
    expect((await db.select().from(broadcasts).where(eq(broadcasts.id, id)))[0]!.status).toBe("scheduled");

    const fetchImpl = answer();
    const done = await runDueBroadcasts({ now: new Date(at.getTime() + 30_000), keys, fetchImpl });
    expect(done.sent).toBeGreaterThanOrEqual(1);
    const [row] = await db.select().from(broadcasts).where(eq(broadcasts.id, id));
    expect(row).toMatchObject({ status: "sent", recipientsCount: 2, audienceKey: `partners|${CITY}|` });

    const rows = await db.select().from(notifications).where(and(eq(notifications.type, "broadcast_partner"), inArray(notifications.userId, [acTech.userId, plainTech.userId])));
    expect(rows.map((r) => r.userId).sort()).toEqual([acTech.userId, plainTech.userId].sort());
    expect(rows[0]!.params).toMatchObject({ title_en: message.titleEn, title_hi: message.titleHi, link: "/partner/jobs" });
    const pushes = (fetchImpl.mock.calls as unknown as [string][]).filter(([url]) => url === sub);
    expect(pushes).toHaveLength(1);
    expect(shown(fetchImpl).find((s) => s.title === message.titleHi)).toMatchObject({ body: message.bodyHi, navigate: expect.stringMatching(/\/hi\/partner\/jobs$/) });

    // Another run sends nothing more.
    expect((await runDueBroadcasts({ now: new Date(at.getTime() + 90_000), keys, fetchImpl: answer() })).sent).toBe(0);
    expect(await db.$count(notifications, and(eq(notifications.type, "broadcast_partner"), eq(notifications.userId, plainTech.userId)))).toBe(1);
    await rejects(cancelBroadcast(desk, id), "NOT_ALLOWED");
    expect((await audits("broadcast.create", desk)).map((a) => a.targetId)).toContain(id);
  });

  it("at most 2 per audience per India day; cancelled ones don't count", async () => {
    const day = new Date(NOW.getTime() + 3 * 24 * HOUR);
    const at = (h: number) => new Date(day.getTime() + h * 60_000).toISOString();
    const one = { to: "partners", cities: [CITY], skills: [acId], ...message };
    const a = await createBroadcast(owner, { ...one, sendAt: at(0) }, { now: NOW });
    await createBroadcast(owner, { ...one, sendAt: at(1) }, { now: NOW });
    await rejects(createBroadcast(owner, { ...one, sendAt: at(2) }, { now: NOW }), "BROADCAST_LIMIT");
    // Another audience isn't limited by this one.
    await createBroadcast(owner, { ...one, skills: [], sendAt: at(2) }, { now: NOW });

    const outsider = await track(createTestStaff("ops_manager", [OTHER]));
    await rejects(cancelBroadcast(outsider, a.id), "NOT_FOUND");
    await cancelBroadcast(desk, a.id);
    expect((await db.select().from(broadcasts).where(eq(broadcasts.id, a.id)))[0]).toMatchObject({ status: "cancelled", cancelledBy: desk.userId });
    await rejects(cancelBroadcast(desk, a.id), "NOT_ALLOWED");
    await createBroadcast(owner, { ...one, sendAt: at(3) }, { now: NOW });
    expect((await audits("broadcast.cancel", desk)).map((r) => r.targetId)).toContain(a.id);
    await rejects(cancelBroadcast(desk, uuidv7()), "NOT_FOUND");
    await rejects(cancelBroadcast(desk, 7), "NOT_FOUND");
  });

  it("refuses external links, times past 30 days, skills for customers", async () => {
    const base = { to: "partners", cities: [CITY], ...message };
    await rejects(createBroadcast(owner, { ...base, link: "https://evil.example/x" }), "VALIDATION");
    await rejects(createBroadcast(owner, { ...base, link: "//evil.example" }), "VALIDATION");
    await rejects(createBroadcast(owner, { ...base, sendAt: new Date(Date.now() + 31 * 24 * HOUR).toISOString() }), "VALIDATION");
    await rejects(createBroadcast(owner, { ...base, sendAt: new Date(Date.now() - HOUR).toISOString() }), "VALIDATION");
    await rejects(createBroadcast(owner, { ...base, to: "customers", skills: [acId] }), "VALIDATION");
    await rejects(createBroadcast(owner, { ...base, titleHi: "" }), "VALIDATION");
  });

  it("send now reaches customers with an address or a booking in the city, not blocked ones", async () => {
    const withAddress = await track(createTestUser("customer"));
    await createAddress(withAddress, { label: "Home", line1: "Ward 3", area: "Bishnupur", city: CITY, pincode: "851101" });
    const withBooking = await track(createTestUser("customer"));
    await db.insert(bookings).values({
      id: uuidv7(),
      code: `B${Date.now().toString().slice(-10)}`,
      customerId: withBooking.userId,
      categoryId: acId,
      status: "completed",
      addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: CITY, pincode: "851134" },
      lat: 25.4,
      lng: 86.1,
      scheduledDate: addDays(todayIST(), -3),
      timeSlot: "09_12",
      issueTags: [],
      inspectionFeePaise: 9900,
      totalDuePaise: 9900,
      createdBy: owner.userId,
      flags: [],
    });
    const blocked = await track(createTestUser("customer"));
    await createAddress(blocked, { label: "Home", line1: "Ward 4", area: "Bishnupur", city: CITY, pincode: "851101" });
    await db.update(profiles).set({ isBlocked: true }).where(eq(profiles.id, blocked.userId));
    await track(createTestUser("customer")); // elsewhere

    expect(await estimateRecipients(desk, { to: "customers", cities: [CITY] })).toBe(2);
    const { id } = await createBroadcast(desk, { to: "customers", cities: [CITY], ...message, link: "" });
    const [row] = await db.select().from(broadcasts).where(eq(broadcasts.id, id));
    expect(row).toMatchObject({ status: "sent", recipientsCount: 2, link: null });
    const got = await db.select({ userId: notifications.userId }).from(notifications).where(eq(notifications.type, "broadcast_customer"));
    const ids = got.map((g) => g.userId);
    expect(ids).toEqual(expect.arrayContaining([withAddress.userId, withBooking.userId]));
    expect(ids).not.toContain(blocked.userId);
  });

  it("the list: scoped staff see their cities' broadcasts only", async () => {
    await createBroadcast(owner, { to: "customers", ...message, sendAt: new Date(NOW.getTime() + 5 * 24 * HOUR).toISOString() }, { now: NOW });
    const all = await listBroadcasts(owner);
    const mine = await listBroadcasts(desk);
    expect(all.some((b) => b.audience.cities.length === 0)).toBe(true);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((b) => b.audience.cities.length > 0 && b.audience.cities.every((c) => c === CITY))).toBe(true);
    await expect(listBroadcasts(finance)).rejects.toThrow(AppError);
  });
});
