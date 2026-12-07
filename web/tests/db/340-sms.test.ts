import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { adminAuditLog, appSettings, bookingEvents, bookingOtps, bookings, notifications, profiles, pushSubscriptions, smsMessages } from "@/lib/db/schema";
import type { ActorType, BookingSource, BookingStatus } from "@/lib/db/schema/enums";
import { addDays, slotStart } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getSmsUsage } from "@/lib/data/sms";
import { saveOwnPushSubscription } from "@/lib/data/notifications";
import { adminAssign } from "@/lib/services/admin-bookings";
import { cancelBooking } from "@/lib/services/bookings";
import { completeJob, startJourney } from "@/lib/services/jobs";
import { notifyBookingEvent } from "@/lib/services/notify";
import { MAX_SMS_ATTEMPTS, SMS_RETRY_GAP_MS, queueSms, resendBookingSms, retryPendingSms, sendSmsMessages } from "@/lib/services/sms";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P6-T10 (FR-C-26, 05 §3.1): customers push can't reach get the status SMS instead (never both);
// the SMS goes after commit, failures are retried by the cron, staff can send one again, and the
// dashboard counts them per month. MSG91 is a fake `fetch`.

const db = requireDb();
const users: string[] = [];
const PIN = { lat: 25.31, lng: 86.14 };
const DAY = addDays(todayIST(), 1);
const MIN = 60_000;
const OTP = "4826";

const ENV = {
  MSG91_AUTH_KEY: "test-key",
  MSG91_TEMPLATE_BOOKING_CONFIRMED: "tpl_confirmed",
  MSG91_TEMPLATE_TECHNICIAN_ASSIGNED: "tpl_assigned",
  MSG91_TEMPLATE_TECHNICIAN_ASSIGNED_HI: "tpl_assigned_hi",
  MSG91_TEMPLATE_ON_THE_WAY: "tpl_way",
  MSG91_TEMPLATE_JOB_COMPLETED: "tpl_done",
};

let acId: string;
let fee: number;
let c: Actor & { phone: string }; // customer, English
let m: Actor & { phone: string }; // technician "Ravi Kumar"
let admin: Actor;

type Sent = { template_id: string; short_url: string; recipients: Record<string, string>[] };
let msg91: ReturnType<typeof vi.fn<typeof fetch>>;
const answers: (number | "error" | "offline")[] = [];
const sent = (): Sent[] => msg91.mock.calls.map((call) => JSON.parse(call[1]!.body as string) as Sent);

function smsOn(env: Record<string, string> = ENV) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  msg91 = vi.fn<typeof fetch>(async () => {
    const next = answers.shift() ?? 200;
    if (next === "offline") throw new TypeError("fetch failed");
    if (next === "error") return Response.json({ type: "error", message: "Invalid mobile" });
    return Response.json({ type: next === 200 ? "success" : "error", message: next === 200 ? `req-${msg91.mock.calls.length}` : "down" }, { status: next });
  });
  vi.stubGlobal("fetch", msg91);
}

async function bookingAt(status: BookingStatus, { source = "phone" as BookingSource, mechanicId = null as string | null } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `S${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status,
    source,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    lat: PIN.lat,
    lng: PIN.lng,
    scheduledDate: DAY,
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    totalDuePaise: fee,
    createdBy: admin.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: OTP });
  return id;
}

/** The event's notifications, as `notifyBookingEvent` writes them inside a service. */
const notify = (bookingId: string, event: string, actor: ActorType = "admin") =>
  withTxRetry(() => db.transaction((tx) => notifyBookingEvent(tx, { bookingId, event, actor })));

const smsOf = (bookingId: string) => db.select().from(smsMessages).where(eq(smsMessages.bookingId, bookingId)).orderBy(smsMessages.createdAt);
const pushOf = async (bookingId: string, type: string) =>
  (await db.select().from(notifications).where(and(eq(notifications.bookingId, bookingId), eq(notifications.userId, c.userId), eq(notifications.type, type))))[0];
const eventsOf = async (bookingId: string) =>
  (await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, bookingId), eq(bookingEvents.event, "sms_sent")))).map((e) => e.payload);

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function subscribe(actor: Actor) {
  await saveOwnPushSubscription(actor, {
    endpoint: `https://fcm.googleapis.com/fcm/send/sms-${uuidv7()}`,
    keys: { p256dh: "BEkYQsk8LQ8uMOUBpUGdy26JsP3uNwtBgxOyUaf_YPXWcyNQFxpgKcTqH62M_4oFIrVrBYfa1bx2zKuPq3uRtKE", auth: Buffer.alloc(16, 7).toString("base64url") },
    app: "customer",
  });
}

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  c = await createTestUser("customer");
  m = await createTestMechanic("approved", [acId]);
  admin = await createTestUser("admin");
  users.push(c.userId, m.userId, admin.userId);
  await db.update(profiles).set({ fullName: "Ravi Kumar" }).where(eq(profiles.id, m.userId));
  await db.update(profiles).set({ fullName: "Asha Devi" }).where(eq(profiles.id, c.userId));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  answers.length = 0;
  await db.update(profiles).set({ preferredLocale: "en" }).where(eq(profiles.id, c.userId));
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, c.userId));
  await db.delete(appSettings).where(eq(appSettings.key, "sms_status_updates_enabled"));
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("a phone booking: an SMS at each step, instead of the push", () => {
  it("assigned (with the start code), on the way, done — sent after commit, logged without the text", async () => {
    smsOn();
    const id = await bookingAt("pending");
    const { code } = (await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, id)))[0]!;
    await adminAssign(admin, id, { mechanicId: m.userId, overrideReason: null });
    const now = slotStart(DAY, "12_15");
    await startJourney(m, id, { now });
    await db.update(bookings).set({ status: "in_repair" }).where(eq(bookings.id, id));
    await completeJob(m, id, "cash", fee, undefined, { now });

    expect(sent()).toEqual([
      { template_id: "tpl_assigned", short_url: "0", recipients: [{ mobiles: c.phone.slice(1), code, name: "Ravi Kumar", phone: m.phone.slice(3), otp: OTP }] },
      { template_id: "tpl_way", short_url: "0", recipients: [{ mobiles: c.phone.slice(1), code, name: "Ravi Kumar" }] },
      { template_id: "tpl_done", short_url: "0", recipients: [{ mobiles: c.phone.slice(1), code, amount: (fee / 100).toLocaleString("en-IN") }] },
    ]);
    const rows = await smsOf(id);
    expect(rows.map((r) => [r.template, r.status, r.attempts, r.userId])).toEqual([
      ["technician_assigned", "sent", 1, c.userId],
      ["on_the_way", "sent", 1, c.userId],
      ["job_completed", "sent", 1, c.userId],
    ]);
    expect(rows.every((r) => r.sentAt && r.providerRef?.startsWith("req-") && r.error === null)).toBe(true);

    // The in-app notification stays; its push never goes (never both).
    for (const type of ["booking_assigned", "journey_started", "job_completed"]) expect(await pushOf(id, type)).toMatchObject({ pushStatus: "skipped", pushAttempts: 0 });
    // The technician's own notifications are untouched by SMS.
    expect(rows.some((r) => r.userId === m.userId)).toBe(false);

    // Staff-only timeline entries name the template, never the text or the code.
    expect(await eventsOf(id)).toEqual(rows.map((r) => ({ template: r.template, smsId: r.id })));
    expect(JSON.stringify(await eventsOf(id))).not.toContain(OTP);
    const own = await getBookingForCustomer(c, id);
    expect(own.events.map((e) => e.event)).not.toContain("sms_sent");
  });

  it("booking confirmed: code, day, slot and the track link", async () => {
    smsOn();
    const id = await bookingAt("pending");
    await notify(id, "created");
    const [one] = sent();
    expect(one!.template_id).toBe("tpl_confirmed");
    expect(one!.recipients[0]).toMatchObject({ slot: "12-3 PM", link: expect.stringMatching(/\/track\?code=S[0-9a-f]{12}$/), date: expect.stringMatching(/^\d{1,2} [A-Z][a-z]{2}$/) });
  });

  it("a Hindi customer gets the Hindi template when there is one", async () => {
    smsOn();
    await db.update(profiles).set({ preferredLocale: "hi" }).where(eq(profiles.id, c.userId));
    const id = await bookingAt("assigned", { mechanicId: m.userId });
    await notify(id, "assigned");
    await notify(id, "created");
    expect(sent().map((s) => s.template_id)).toEqual(["tpl_assigned_hi", "tpl_confirmed"]);
  });
});

describe("who gets an SMS (05 §3.1)", () => {
  it("an app booking: the push when the customer has one on the customer app, else the SMS", async () => {
    smsOn();
    const withPush = await bookingAt("pending", { source: "app" });
    await subscribe(c);
    await notify(withPush, "created");
    expect(await smsOf(withPush)).toEqual([]);
    expect((await pushOf(withPush, "booking_created"))!.pushAttempts).toBe(1); // the push went (off in test:db → skipped)

    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, c.userId));
    const noPush = await bookingAt("pending", { source: "app" });
    await notify(noPush, "created");
    expect((await smsOf(noPush)).map((r) => r.status)).toEqual(["sent"]);
  });

  it("a phone booking gets the SMS even with push", async () => {
    smsOn();
    await subscribe(c);
    const id = await bookingAt("pending", { source: "whatsapp" });
    await notify(id, "created");
    expect((await smsOf(id)).map((r) => r.status)).toEqual(["sent"]);
  });

  it("the push as before while staff turned status SMS off, or the template isn't set up", async () => {
    smsOn();
    await db.insert(appSettings).values({ key: "sms_status_updates_enabled", value: false });
    const off = await bookingAt("pending");
    await notify(off, "created");
    expect(await smsOf(off)).toEqual([]);
    expect((await pushOf(off, "booking_created"))!.pushAttempts).toBe(1);

    await db.delete(appSettings).where(eq(appSettings.key, "sms_status_updates_enabled"));
    smsOn({ MSG91_AUTH_KEY: "test-key", MSG91_TEMPLATE_BOOKING_CONFIRMED: "" });
    const noTemplate = await bookingAt("pending");
    await notify(noTemplate, "created");
    expect(await smsOf(noTemplate)).toEqual([]);
    expect(msg91).not.toHaveBeenCalled();
  });

  it("no SMS for steps without one (estimate, arrived, reminders) or for a customer who cancelled", async () => {
    smsOn();
    const id = await bookingAt("arrived", { mechanicId: m.userId });
    for (const event of ["arrived", "estimate_submitted", "slot_reminder"]) await notify(id, event, "mechanic");
    await notify(id, "cancelled", "customer");
    expect(await smsOf(id)).toEqual([]);
  });
});

describe("sending and retrying", () => {
  it("MSG91 failing: `failed`, retried by the cron after 2 min, at most 3 tries", async () => {
    smsOn();
    answers.push(503, "offline", "error");
    const id = await bookingAt("pending");
    await notify(id, "created");
    let [row] = await smsOf(id);
    expect(row).toMatchObject({ status: "failed", attempts: 1, error: "http_503_error" });

    const t0 = row!.createdAt.getTime();
    expect(await retryPendingSms({ now: new Date(t0 + 90_000) })).toEqual({ sent: 0, failed: 0, skipped: 0 }); // the 2-min gap
    expect(await retryPendingSms({ now: new Date(t0 + 4 * MIN) })).toMatchObject({ failed: 1 });
    [row] = await smsOf(id);
    expect(row).toMatchObject({ status: "failed", attempts: 2, error: "network" });
    expect(await retryPendingSms({ now: new Date(t0 + 7 * MIN) })).toMatchObject({ failed: 1 });
    [row] = await smsOf(id);
    expect(row).toMatchObject({ attempts: MAX_SMS_ATTEMPTS, error: "http_200_error" });
    expect(await retryPendingSms({ now: new Date(t0 + 10 * MIN) })).toEqual({ sent: 0, failed: 0, skipped: 0 });
    expect(msg91).toHaveBeenCalledTimes(3);
  });

  it("a row never sent (crash after commit) goes with the cron; sending twice sends once", async () => {
    smsOn();
    const id = await bookingAt("pending");
    const at = new Date(Date.now() - 2 * MIN);
    const [smsId] = await db.transaction((tx) => queueSms(tx, [{ userId: c.userId, template: "booking_confirmed", bookingId: id }], at)); // no withTxRetry: no after-commit send
    expect((await smsOf(id))[0]).toMatchObject({ status: "pending", attempts: 0 });
    await Promise.all([retryPendingSms(), sendSmsMessages([smsId!])]);
    expect(msg91).toHaveBeenCalledTimes(1);
    expect((await smsOf(id))[0]).toMatchObject({ status: "sent", attempts: 1 });
  });

  it("skipped: too late (on the way after 30 min), the booking cancelled meanwhile, SMS off on this server", async () => {
    smsOn();
    const late = await bookingAt("on_the_way", { mechanicId: m.userId });
    const old = new Date(Date.now() - 31 * MIN);
    await db.transaction((tx) => queueSms(tx, [{ userId: c.userId, template: "on_the_way", bookingId: late }], old));
    expect(await retryPendingSms()).toMatchObject({ skipped: 1 });
    expect((await smsOf(late))[0]).toMatchObject({ status: "skipped", error: "too_late" });

    const cancelled = await bookingAt("pending");
    await db.transaction((tx) => queueSms(tx, [{ userId: c.userId, template: "booking_confirmed", bookingId: cancelled }], new Date(Date.now() - 2 * MIN)));
    await cancelBooking(admin, cancelled, "Customer called");
    await retryPendingSms();
    expect((await smsOf(cancelled))[0]).toMatchObject({ status: "skipped", error: "cancelled" });

    vi.unstubAllEnvs();
    const off = await bookingAt("pending");
    const [offId] = await db.transaction((tx) => queueSms(tx, [{ userId: c.userId, template: "booking_confirmed", bookingId: off }]));
    expect(await sendSmsMessages([offId!])).toEqual({ sent: 0, failed: 0, skipped: 1 });
    expect((await smsOf(off))[0]).toMatchObject({ status: "skipped", error: "not_configured" });
    expect(msg91).not.toHaveBeenCalled();
  });

  it("an unknown template or a booking that can't fill it is skipped", async () => {
    smsOn();
    const id = await bookingAt("pending");
    const [a] = await db.transaction((tx) => queueSms(tx, [{ userId: c.userId, template: "technician_assigned", bookingId: id }]));
    const b = uuidv7();
    await db.insert(smsMessages).values({ id: b, userId: c.userId, bookingId: id, template: "old_template" });
    const d = uuidv7();
    await db.insert(smsMessages).values({ id: d, userId: c.userId, bookingId: null, template: "job_completed" });
    expect(await sendSmsMessages([a!, b, d])).toEqual({ sent: 0, failed: 0, skipped: 3 });
    const errors = Object.fromEntries((await db.select().from(smsMessages).where(eq(smsMessages.userId, c.userId))).map((r) => [r.id, r.error]));
    expect([errors[a!], errors[b], errors[d]]).toEqual(["no_values", "unknown_template", "no_booking"]);
    expect(await sendSmsMessages([])).toEqual({ sent: 0, failed: 0, skipped: 0 });
  });
});

describe("staff: send again (09 §6.1)", () => {
  it("the templates that fit the status, to the customer, audit-logged; not twice within a minute", async () => {
    smsOn();
    await subscribe(c); // an app customer with push: staff can still send the SMS
    const id = await bookingAt("assigned", { source: "app", mechanicId: m.userId });
    const smsId = await resendBookingSms(admin, id, "technician_assigned");
    expect((await smsOf(id)).map((r) => [r.id, r.template, r.status])).toEqual([[smsId, "technician_assigned", "sent"]]);
    expect(sent()[0]!.recipients[0]).toMatchObject({ otp: OTP, name: "Ravi Kumar" });
    const [audit] = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.targetId, id), eq(adminAuditLog.action, "booking.sms_resend")));
    expect(audit).toMatchObject({ adminId: admin.userId, targetTable: "bookings", payload: { template: "technician_assigned" } });

    await rejects(resendBookingSms(admin, id, "technician_assigned"), "SMS_RECENTLY_SENT");
    await resendBookingSms(admin, id, "booking_confirmed"); // another template is fine
    await rejects(resendBookingSms(admin, id, "job_completed"), "NOT_ALLOWED");
    await rejects(resendBookingSms(admin, id, "on_the_way"), "NOT_ALLOWED");
  });

  it("staff only; a known booking and template; SMS set up", async () => {
    const id = await bookingAt("pending");
    await rejects(resendBookingSms(c, id, "booking_confirmed"), "FORBIDDEN");
    await rejects(resendBookingSms(admin, "nope", "booking_confirmed"), "NOT_FOUND");
    await rejects(resendBookingSms(admin, uuidv7(), "booking_confirmed"), "NOT_FOUND");
    await rejects(resendBookingSms(admin, id, "partner_welcome"), "VALIDATION");
    await rejects(resendBookingSms(admin, id, "anything"), "VALIDATION");
    await rejects(resendBookingSms(admin, id, "booking_confirmed"), "SMS_NOT_CONFIGURED");
  });
});

describe("SMS per month (dashboard)", () => {
  it("counts sent SMS by India month at the setting's price; staff only", async () => {
    await rejects(getSmsUsage(c), "FORBIDDEN");
    const now = new Date("2031-03-10T06:00:00Z");
    const before = await getSmsUsage(admin, { now });
    expect(before.months.map((x) => x.month)).toEqual(["2031-03", "2031-02", "2031-01", "2030-12", "2030-11", "2030-10"]);
    expect(before.pricePaise).toBe(25);

    // 1 Mar 00:10 India time is still 28 Feb in UTC: it counts for March.
    const rows = [
      { sentAt: new Date("2031-02-28T18:40:00Z"), status: "sent" as const },
      { sentAt: new Date("2031-03-05T10:00:00Z"), status: "sent" as const },
      { sentAt: new Date("2031-02-10T10:00:00Z"), status: "sent" as const },
      { sentAt: new Date("2031-03-06T10:00:00Z"), status: "failed" as const },
    ];
    await db.insert(smsMessages).values(rows.map((r) => ({ id: uuidv7(), userId: c.userId, template: "booking_confirmed", ...r })));
    const after = await getSmsUsage(admin, { now });
    const diff = after.months.map((x, i) => x.sent - before.months[i]!.sent);
    expect(diff).toEqual([2, 1, 0, 0, 0, 0]);
    expect(after.months[0]!.costPaise).toBe(after.months[0]!.sent * 25);
  });
});

it("the retry gap is the one the cron documents", () => {
  expect(SMS_RETRY_GAP_MS).toBe(2 * MIN);
});
