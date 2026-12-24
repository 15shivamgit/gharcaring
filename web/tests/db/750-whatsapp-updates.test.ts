import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { appSettings, bookingEvents, bookingOtps, bookings, notifications, profiles, pushSubscriptions, smsMessages } from "@/lib/db/schema";
import type { BookingSource, BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getSmsUsage } from "@/lib/data/sms";
import { saveOwnPushSubscription } from "@/lib/data/notifications";
import { notifyBookingEvent } from "@/lib/services/notify";
import { MAX_SMS_ATTEMPTS, SMS_RETRY_GAP_MS, queueSms, resendBookingSms, retryPendingSms, sendSmsMessages } from "@/lib/services/sms";
import { MSG91_WHATSAPP_URL } from "@/lib/sms/whatsapp-updates";
import { MSG91_FLOW_URL } from "@/lib/sms/msg91";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P9-T05 (05 §3.3): customers who opted in get their booking updates on WhatsApp. It replaces the
// status SMS (never both), the push goes as before, and a WhatsApp MSG91 refuses goes as an SMS at
// once. With the setting off nothing changes. Technicians who opted in get their job updates on
// WhatsApp too (P9-T06), besides the push. MSG91 is a fake `fetch`.

const db = requireDb();
const users: string[] = [];
const DAY = addDays(todayIST(), 1);
const MIN = 60_000;
const OTP = "5937";
const KEY = "whatsapp_status_updates_enabled";
const PARTNER_KEY = "whatsapp_partner_updates_enabled";

const ENV = {
  MSG91_AUTH_KEY: "test-key",
  MSG91_WHATSAPP_NUMBER: "919800000000",
  MSG91_TEMPLATE_BOOKING_CONFIRMED: "tpl_confirmed",
  MSG91_TEMPLATE_TECHNICIAN_ASSIGNED: "tpl_assigned",
  MSG91_TEMPLATE_REVISIT_APPROVED: "tpl_revisit",
  MSG91_WHATSAPP_TEMPLATE_BOOKING_CONFIRMED: "gc_confirmed",
  MSG91_WHATSAPP_TEMPLATE_TECHNICIAN_ASSIGNED: "gc_assigned",
  MSG91_WHATSAPP_TEMPLATE_TECHNICIAN_ASSIGNED_HI: "gc_assigned",
  MSG91_WHATSAPP_TEMPLATE_PARTNER_JOB_ASSIGNED: "gc_partner_assigned",
  MSG91_WHATSAPP_TEMPLATE_PARTNER_JOB_ASSIGNED_HI: "gc_partner_assigned",
  MSG91_WHATSAPP_TEMPLATE_PARTNER_JOB_RESCHEDULED: "gc_partner_moved",
  MSG91_WHATSAPP_TEMPLATE_PARTNER_JOB_CANCELLED: "gc_partner_cancelled",
};

let acId: string;
let fee: number;
let c: Actor & { phone: string };
let m: Actor & { phone: string };
let m2: Actor & { phone: string };
let admin: Actor;

type Call = { url: string; body: Record<string, unknown> };
let calls: Call[] = [];
/** The next WhatsApp answers ("refuse" = MSG91 says no); SMS always succeeds. */
const waAnswers: ("ok" | "refuse")[] = [];

function msg91On(env: Record<string, string> = ENV) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init!.body as string) as Record<string, unknown> });
      if (String(url) === MSG91_WHATSAPP_URL) {
        return (waAnswers.shift() ?? "ok") === "ok"
          ? Response.json({ status: "success", hasError: false, request_id: `wa-${calls.length}` })
          : Response.json({ status: "fail", hasError: true }, { status: 400 });
      }
      return Response.json({ type: "success", message: `req-${calls.length}` });
    }),
  );
}

const whatsAppCalls = () => calls.filter((x) => x.url === MSG91_WHATSAPP_URL);
const smsCalls = () => calls.filter((x) => x.url === MSG91_FLOW_URL);
type Template = { name: string; language: { code: string }; to_and_components: { to: string[]; components: Record<string, { value: string }> }[] };
const templateOf = (call: Call) => (call.body.payload as { template: Template }).template;
const valuesOf = (call: Call) => Object.values(templateOf(call).to_and_components[0]!.components).map((x) => x.value);

const setOn = (on: boolean) => db.insert(appSettings).values({ key: KEY, value: on }).onDuplicateKeyUpdate({ set: { value: on } });
const optIn = (at: Date | null) => db.update(profiles).set({ whatsappOptInAt: at }).where(eq(profiles.id, c.userId));

async function bookingAt(status: BookingStatus, { source = "phone" as BookingSource, mechanicId = null as string | null } = {}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `W${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId,
    categoryId: acId,
    status,
    source,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    lat: 25.31,
    lng: 86.14,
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

const notify = (bookingId: string, event: string, payload?: Record<string, unknown>) =>
  withTxRetry(() => db.transaction((tx) => notifyBookingEvent(tx, { bookingId, event, actor: "admin", payload })));
const rowsOf = (bookingId: string) => db.select().from(smsMessages).where(eq(smsMessages.bookingId, bookingId)).orderBy(smsMessages.createdAt, smsMessages.id);
const pushOf = async (bookingId: string, type: string) =>
  (await db.select().from(notifications).where(and(eq(notifications.bookingId, bookingId), eq(notifications.userId, c.userId), eq(notifications.type, type))))[0];
const eventsOf = async (bookingId: string, event: string) =>
  (await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, bookingId), eq(bookingEvents.event, event)))).map((e) => e.payload);

async function subscribe() {
  await saveOwnPushSubscription(c, {
    endpoint: `https://fcm.googleapis.com/fcm/send/wa-${uuidv7()}`,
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
  m2 = await createTestMechanic("approved", [acId]);
  admin = await createTestUser("admin");
  users.push(c.userId, m.userId, m2.userId, admin.userId);
  await db.update(profiles).set({ fullName: "राजू शर्मा" }).where(eq(profiles.id, m.userId));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  calls = [];
  waAnswers.length = 0;
  for (const id of [c.userId, m.userId, m2.userId]) await db.update(profiles).set({ preferredLocale: "en", whatsappOptInAt: null }).where(eq(profiles.id, id));
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, c.userId));
  await db.delete(appSettings).where(eq(appSettings.key, KEY));
  await db.delete(appSettings).where(eq(appSettings.key, PARTNER_KEY));
});

afterAll(async () => {
  await db.delete(appSettings).where(eq(appSettings.key, KEY));
  await db.delete(appSettings).where(eq(appSettings.key, PARTNER_KEY));
  await deleteTestUsers(users);
  await closeDb();
});

describe("an opted-in customer (05 §3.3)", () => {
  it("gets the WhatsApp update instead of the SMS; values in order, Unicode kept; logged without the text", async () => {
    msg91On();
    await setOn(true);
    await optIn(new Date());
    const id = await bookingAt("assigned", { mechanicId: m.userId });
    const { code } = (await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, id)))[0]!;
    await notify(id, "assigned");

    expect(smsCalls()).toHaveLength(0);
    const [wa] = whatsAppCalls();
    expect(wa!.body).toMatchObject({ integrated_number: "919800000000", content_type: "template" });
    expect(templateOf(wa!)).toMatchObject({ name: "gc_assigned", language: { code: "en" }, to_and_components: [{ to: [c.phone.slice(1)] }] });
    expect(valuesOf(wa!)).toEqual(["राजू शर्मा", m.phone.slice(3), code, OTP]);

    const rows = await rowsOf(id);
    expect(rows.map((r) => [r.channel, r.template, r.status, r.attempts, r.fallbackSms])).toEqual([["whatsapp", "technician_assigned", "sent", 1, true]]);
    expect(rows[0]!.providerRef).toMatch(/^wa-/);
    // A phone booking: the push still doesn't go (as with the SMS); the in-app row is there.
    expect(await pushOf(id, "booking_assigned")).toMatchObject({ pushStatus: "skipped", pushAttempts: 0 });
    expect(await eventsOf(id, "whatsapp_sent")).toEqual([{ template: "technician_assigned", smsId: rows[0]!.id }]);
    expect(await eventsOf(id, "sms_sent")).toEqual([]);
    expect(JSON.stringify(await eventsOf(id, "whatsapp_sent"))).not.toContain(OTP);
    expect((await getBookingForCustomer(c, id)).events.map((e) => e.event)).not.toContain("whatsapp_sent");
  });

  it("with app push: the push goes as before, and WhatsApp too (no SMS fallback)", async () => {
    msg91On();
    await setOn(true);
    await optIn(new Date());
    await subscribe();
    const id = await bookingAt("pending", { source: "app" });
    await notify(id, "created");
    expect(whatsAppCalls()).toHaveLength(1);
    expect(valuesOf(whatsAppCalls()[0]!)).toEqual([expect.stringMatching(/^W/), expect.stringMatching(/^\d{1,2} [A-Z][a-z]{2}$/), "12 – 3 PM", expect.stringMatching(/\/track\?code=W/)]);
    expect((await rowsOf(id)).map((r) => [r.channel, r.fallbackSms])).toEqual([["whatsapp", false]]);
    expect((await pushOf(id, "booking_created"))!.pushAttempts).toBe(1); // the push went (off in test:db → skipped)
  });

  it("a Hindi customer gets the Hindi translation when there is one", async () => {
    msg91On();
    await setOn(true);
    await optIn(new Date());
    await db.update(profiles).set({ preferredLocale: "hi" }).where(eq(profiles.id, c.userId));
    const id = await bookingAt("assigned", { mechanicId: m.userId });
    await notify(id, "assigned");
    await notify(id, "created");
    expect(whatsAppCalls().map((x) => [templateOf(x).name, templateOf(x).language.code])).toEqual([
      ["gc_assigned", "hi"],
      ["gc_confirmed", "en"],
    ]);
  });

  it("refused by MSG91: the SMS goes at once, and the WhatsApp isn't tried again", async () => {
    msg91On();
    await setOn(true);
    await optIn(new Date());
    waAnswers.push("refuse");
    const id = await bookingAt("pending");
    await notify(id, "created");
    expect(whatsAppCalls()).toHaveLength(1);
    expect(smsCalls().map((x) => x.body.template_id)).toEqual(["tpl_confirmed"]);
    const rows = await rowsOf(id);
    const wa = rows.find((r) => r.channel === "whatsapp")!;
    const sms = rows.find((r) => r.channel === "sms")!;
    expect(wa).toMatchObject({ status: "failed", attempts: MAX_SMS_ATTEMPTS, error: "http_400_error" });
    expect(sms).toMatchObject({ status: "sent", template: "booking_confirmed", fallbackSms: false });
    expect(sms.createdAt.getTime()).toBe(wa.createdAt.getTime());
    expect(await eventsOf(id, "sms_sent")).toEqual([{ template: "booking_confirmed", smsId: sms.id }]);

    // The cron leaves both alone.
    calls = [];
    await retryPendingSms({ now: new Date(Date.now() + 5 * MIN) });
    expect(calls.filter((x) => JSON.stringify(x.body).includes(id.slice(-12)))).toHaveLength(0);
  });

  it("refused with no SMS due (app push): retried like an SMS", async () => {
    msg91On();
    await setOn(true);
    await optIn(new Date());
    await subscribe();
    waAnswers.push("refuse");
    const id = await bookingAt("pending", { source: "app" });
    await notify(id, "created");
    expect(smsCalls()).toHaveLength(0);
    expect((await rowsOf(id)).map((r) => [r.status, r.attempts])).toEqual([["failed", 1]]);
    const [row] = await rowsOf(id);
    await sendSmsMessages([row!.id], { now: new Date(row!.triedAt!.getTime() + SMS_RETRY_GAP_MS + 1000) });
    expect((await rowsOf(id)).map((r) => [r.channel, r.status, r.attempts])).toEqual([["whatsapp", "sent", 2]]);
    expect(smsCalls()).toHaveLength(0);
  });

  it("switched off on the server before it went: the SMS instead (fallback) or nothing", async () => {
    msg91On({ ...ENV, MSG91_WHATSAPP_NUMBER: "" });
    const withFallback = await bookingAt("pending");
    const without = await bookingAt("pending");
    const ids = await withTxRetry(() =>
      db.transaction((tx) =>
        queueSms(tx, [
          { userId: c.userId, template: "booking_confirmed", bookingId: withFallback, channel: "whatsapp", fallbackSms: true },
          { userId: c.userId, template: "booking_confirmed", bookingId: without, channel: "whatsapp" },
        ]),
      ),
    );
    await sendSmsMessages(ids);
    expect(whatsAppCalls()).toHaveLength(0);
    expect((await rowsOf(withFallback)).map((r) => [r.channel, r.status, r.error])).toEqual([
      ["whatsapp", "skipped", "not_configured"],
      ["sms", "sent", null],
    ]);
    expect((await rowsOf(without)).map((r) => [r.channel, r.status, r.error])).toEqual([["whatsapp", "skipped", "not_configured"]]);
  });

  it("too late, cancelled or missing values: skipped, with no fallback SMS", async () => {
    msg91On();
    const old = await bookingAt("on_the_way", { mechanicId: m.userId });
    const cancelled = await bookingAt("cancelled");
    const noTech = await bookingAt("pending");
    const ids = await withTxRetry(() =>
      db.transaction(async (tx) => [
        ...(await queueSms(tx, [{ userId: c.userId, template: "booking_confirmed", bookingId: old, channel: "whatsapp", fallbackSms: true }], new Date(Date.now() - 13 * 60 * MIN))),
        ...(await queueSms(tx, [
          { userId: c.userId, template: "booking_confirmed", bookingId: cancelled, channel: "whatsapp", fallbackSms: true },
          { userId: c.userId, template: "technician_assigned", bookingId: noTech, channel: "whatsapp", fallbackSms: true },
        ])),
      ]),
    );
    await sendSmsMessages(ids);
    expect(calls).toHaveLength(0);
    expect((await rowsOf(old)).map((r) => r.error)).toEqual(["too_late"]);
    expect((await rowsOf(cancelled)).map((r) => r.error)).toEqual(["cancelled"]);
    expect((await rowsOf(noTech)).map((r) => r.error)).toEqual(["no_values"]);
  });
});

describe("who doesn't get WhatsApp", () => {
  it("setting off (the default), not opted in, or that update has no WhatsApp template: the SMS as before", async () => {
    msg91On();
    await optIn(new Date());
    const off = await bookingAt("pending");
    await notify(off, "created");

    await setOn(true);
    await optIn(null);
    const notOptedIn = await bookingAt("pending");
    await notify(notOptedIn, "created");

    await optIn(new Date());
    const revisit = await bookingAt("pending");
    await notify(revisit, "revisit_approved");

    expect(whatsAppCalls()).toHaveLength(0);
    expect(smsCalls().map((x) => x.body.template_id)).toEqual(["tpl_confirmed", "tpl_confirmed", "tpl_revisit"]);
    for (const id of [off, notOptedIn, revisit]) expect((await rowsOf(id)).map((r) => r.channel)).toEqual(["sms"]);
  });

  it("the technician never gets the customer's WhatsApp", async () => {
    msg91On();
    await setOn(true);
    await optIn(new Date());
    await db.update(profiles).set({ whatsappOptInAt: new Date() }).where(eq(profiles.id, m.userId));
    const id = await bookingAt("assigned", { mechanicId: m.userId });
    await notify(id, "assigned");
    expect((await rowsOf(id)).map((r) => r.userId)).toEqual([c.userId]);
  });
});

describe("technicians (P9-T06)", () => {
  const partnerOn = async (...ids: string[]) => {
    await db.insert(appSettings).values({ key: PARTNER_KEY, value: true }).onDuplicateKeyUpdate({ set: { value: true } });
    for (const id of ids) await db.update(profiles).set({ whatsappOptInAt: new Date() }).where(eq(profiles.id, id));
  };
  const toMechanic = (id: string) => calls.filter((x) => x.url === MSG91_WHATSAPP_URL && templateOf(x).to_and_components[0]!.to[0] === id.slice(1));

  it("a job staff gave them: code, service, day, slot, area, job page — in their language; besides the push", async () => {
    msg91On();
    await partnerOn(m.userId);
    await db.update(profiles).set({ preferredLocale: "hi" }).where(eq(profiles.id, m.userId));
    const id = await bookingAt("assigned", { mechanicId: m.userId });
    const { code } = (await db.select({ code: bookings.code }).from(bookings).where(eq(bookings.id, id)))[0]!;
    await notify(id, "assigned");
    const [wa] = toMechanic(m.phone);
    expect(templateOf(wa!)).toMatchObject({ name: "gc_partner_assigned", language: { code: "hi" } });
    const ac = (await getActiveCategoryBySlug("ac-repair"))!;
    expect(valuesOf(wa!)).toEqual([code, ac.nameHi, expect.stringMatching(/^\d{1,2} /), "12 – 3 PM", "Ulao", expect.stringMatching(new RegExp(`/hi/partner/jobs/${id}$`))]);
    const rows = (await rowsOf(id)).filter((r) => r.userId === m.userId);
    expect(rows.map((r) => [r.channel, r.template, r.status, r.fallbackSms])).toEqual([["whatsapp", "partner_job_assigned", "sent", false]]);
    expect(await eventsOf(id, "whatsapp_sent")).toContainEqual({ template: "partner_job_assigned", smsId: rows[0]!.id });
    const [notice] = await db.select().from(notifications).where(and(eq(notifications.bookingId, id), eq(notifications.userId, m.userId), eq(notifications.type, "job_assigned")));
    expect(notice!.pushAttempts).toBe(1); // the push went too (off in test:db → skipped)
  });

  it("a new time, a cancelled job, a job given to someone else", async () => {
    msg91On();
    await partnerOn(m.userId, m2.userId);
    const moved = await bookingAt("assigned", { mechanicId: m.userId });
    await notify(moved, "rescheduled");
    const cancelled = await bookingAt("cancelled", { mechanicId: m.userId });
    await notify(cancelled, "cancelled");
    const taken = await bookingAt("assigned", { mechanicId: m2.userId });
    await notify(taken, "reassigned", { mechanicId: m2.userId, previousMechanicId: m.userId });

    expect(toMechanic(m.phone).map((x) => templateOf(x).name)).toEqual(["gc_partner_moved", "gc_partner_cancelled", "gc_partner_cancelled"]);
    expect(valuesOf(toMechanic(m.phone)[0]!)).toEqual([expect.stringMatching(/^W/), expect.any(String), "12 – 3 PM", expect.stringMatching(new RegExp(`/en/partner/jobs/${moved}$`))]);
    expect(valuesOf(toMechanic(m.phone)[1]!)).toEqual([expect.stringMatching(/^W/), expect.any(String), "12 – 3 PM"]);
    // The new technician hears of the job given to them.
    expect(toMechanic(m2.phone).map((x) => templateOf(x).name)).toEqual(["gc_partner_assigned"]);
  });

  it("offers stay push only; nothing without opt-in, with the setting off, or without the template", async () => {
    msg91On();
    await notify(await bookingAt("assigned", { mechanicId: m.userId }), "assigned"); // setting off
    await partnerOn();
    await notify(await bookingAt("assigned", { mechanicId: m.userId }), "assigned"); // not opted in
    await partnerOn(m.userId);
    await notify(await bookingAt("pending"), "offer_sent", { mechanicId: m.userId });
    await notify(await bookingAt("assigned", { mechanicId: m.userId }), "slot_reminder");
    msg91On({ ...ENV, MSG91_WHATSAPP_TEMPLATE_PARTNER_JOB_RESCHEDULED: "" });
    await notify(await bookingAt("assigned", { mechanicId: m.userId }), "rescheduled");
    expect(toMechanic(m.phone)).toHaveLength(0);
  });

  it("assigned / rescheduled no longer theirs when it goes: skipped; cancelled still goes", async () => {
    msg91On();
    const other = await bookingAt("assigned", { mechanicId: m2.userId });
    const gone = await bookingAt("cancelled", { mechanicId: m.userId });
    const ids = await withTxRetry(() =>
      db.transaction((tx) =>
        queueSms(tx, [
          { userId: m.userId, template: "partner_job_assigned", bookingId: other, channel: "whatsapp" },
          { userId: m.userId, template: "partner_job_rescheduled", bookingId: gone, channel: "whatsapp" },
          { userId: m.userId, template: "partner_job_cancelled", bookingId: gone, channel: "whatsapp" },
        ]),
      ),
    );
    await sendSmsMessages(ids);
    const rows = await db.select().from(smsMessages).where(and(eq(smsMessages.userId, m.userId), eq(smsMessages.channel, "whatsapp")));
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(ids.map((x) => [byId.get(x)!.status, byId.get(x)!.error])).toEqual([
      ["skipped", "not_theirs"],
      ["skipped", "cancelled"],
      ["sent", null],
    ]);
  });

  it("an unknown template on either channel is skipped", async () => {
    msg91On();
    const id = await bookingAt("pending");
    await db.insert(smsMessages).values([
      { id: uuidv7(), userId: c.userId, bookingId: id, template: "nope", channel: "whatsapp" },
      { id: uuidv7(), userId: c.userId, bookingId: id, template: "nope", channel: "sms" },
    ]);
    await sendSmsMessages((await rowsOf(id)).map((r) => r.id));
    expect((await rowsOf(id)).map((r) => [r.status, r.error])).toEqual([
      ["skipped", "unknown_template"],
      ["skipped", "unknown_template"],
    ]);
  });
});

describe("staff", () => {
  it("Send SMS again isn't blocked by a WhatsApp that just went, and stays SMS", async () => {
    msg91On();
    await setOn(true);
    await optIn(new Date());
    const id = await bookingAt("pending");
    await notify(id, "created");
    await resendBookingSms(admin, id, "booking_confirmed");
    expect((await rowsOf(id)).map((r) => [r.channel, r.status])).toEqual([
      ["whatsapp", "sent"],
      ["sms", "sent"],
    ]);
  });

  it("the dashboard counts WhatsApp apart, at its own price", async () => {
    const now = new Date("2032-05-10T06:00:00Z");
    const before = await getSmsUsage(admin, { now });
    expect(before.whatsappPricePaise).toBe(15);
    await db.insert(smsMessages).values([
      { id: uuidv7(), userId: c.userId, template: "booking_confirmed", channel: "whatsapp", status: "sent", sentAt: new Date("2032-05-02T10:00:00Z") },
      { id: uuidv7(), userId: c.userId, template: "booking_confirmed", channel: "whatsapp", status: "sent", sentAt: new Date("2032-05-03T10:00:00Z") },
      { id: uuidv7(), userId: c.userId, template: "booking_confirmed", channel: "sms", status: "sent", sentAt: new Date("2032-05-03T10:00:00Z") },
      { id: uuidv7(), userId: c.userId, template: "booking_confirmed", channel: "whatsapp", status: "failed", sentAt: new Date("2032-05-04T10:00:00Z") },
    ]);
    const after = await getSmsUsage(admin, { now });
    const [may, mayBefore] = [after.months[0]!, before.months[0]!];
    expect([may.sent - mayBefore.sent, may.whatsapp - mayBefore.whatsapp]).toEqual([1, 2]);
    expect(may.costPaise).toBe(may.sent * after.pricePaise + may.whatsapp * 15);
  });
});
