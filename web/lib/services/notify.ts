import "server-only";
import { after } from "next/server";
import { and, eq, gte, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { afterCommit } from "@/lib/db/retry";
import {
  appSettings,
  bookings,
  notifications,
  profiles,
  pushSubscriptions,
  rolePermissions,
  serviceCategories,
  staffMembers,
  type NotificationParams,
} from "@/lib/db/schema";
import type { ActorType, BookingSource } from "@/lib/db/schema/enums";
import { MAX_OTP_ATTEMPTS } from "@/lib/bookings/job-rules";
import { activeTemplateOverrides } from "@/lib/data/message-templates";
import type { Locale } from "@/lib/i18n/config";
import { loadMessages } from "@/lib/i18n/messages";
import {
  bodyKey,
  formatDistance,
  isNotificationType,
  noticePath,
  noticeText,
  noticeTopic,
  noticeTtlSeconds,
  noticeUrgency,
  titleKey,
  type NotificationType,
} from "@/lib/notifications/catalog";
import { mayNotify, noticesFor, type Recipient } from "@/lib/notifications/rules";
import { pushMessage } from "@/lib/push/message";
import { sendPush, type PushResult } from "@/lib/push/send";
import { readVapidKeys, type VapidKeys } from "@/lib/push/vapid";
import { resolveSetting } from "@/lib/settings/registry";
import { smsReady } from "@/lib/sms/config";
import { smsTemplateFor, wantsSms, type SmsTemplate } from "@/lib/sms/templates";
import { isWhatsAppTemplate, partnerWhatsAppTemplateFor, wantsWhatsApp, whatsAppReady, type WhatsAppTemplate } from "@/lib/sms/whatsapp-updates";
import { siteUrl } from "./push";
import { queueSms, type SmsDraft } from "./sms";

/*
 * Notifications and their push (P6-T03; 06 §13, 05 §5, 03 §3). The `notifications` table is the
 * outbox: services insert the rows inside the transaction that writes the event, and the push goes
 * after commit (`afterCommit` → Next's `after()`, or inline outside a request). The cron
 * `send-pending-push` retries what failed or never went.
 */

export type NotificationDraft = {
  userId: string;
  type: NotificationType;
  params?: NotificationParams;
  bookingId?: string | null;
  /** False: an SMS goes instead (P6-T10), so the row is only the in-app notification. */
  push?: boolean;
};

/** Retry window: younger rows are still being sent inline; older ones are past any TTL. */
export const RETRY_GRACE_MS = 60_000;
export const RETRY_MAX_AGE_MS = 12 * 60 * 60_000;
/** A failed try waits this long before the next one. */
export const RETRY_GAP_MS = 2 * 60_000;
export const MAX_PUSH_ATTEMPTS = 5;
const RETRY_BATCH = 200;
const RETRY_CHUNK = 20;
const RETRY_BUDGET_MS = 60_000;

/**
 * Inserts the rows inside the caller's transaction; their push goes once it has committed.
 * `pushAfterCommit: false`: the caller sends the push itself (a broadcast, in groups).
 */
export async function queueNotifications(tx: Tx, drafts: NotificationDraft[], now = new Date(), { pushAfterCommit = true }: { pushAfterCommit?: boolean } = {}): Promise<string[]> {
  if (drafts.length === 0) return [];
  const rows = drafts.map((d) => ({
    id: uuidv7(),
    userId: d.userId,
    type: d.type,
    titleKey: titleKey(d.type),
    bodyKey: bodyKey(d.type),
    params: d.params ?? {},
    bookingId: d.bookingId ?? null,
    ...(d.push === false ? { pushStatus: "skipped" as const } : {}),
    createdAt: now,
  }));
  await tx.insert(notifications).values(rows);
  const ids = rows.map((r) => r.id);
  const push = rows.filter((_, i) => drafts[i]!.push !== false).map((r) => r.id);
  if (push.length && pushAfterCommit) afterCommit(() => pushSoon(push));
  return ids;
}

/**
 * A chat message's notice (06 §19.3): one in-app row per booking while it is unread. An unread row
 * of the same type is brought up to date (text, time) and pushed again; else a new row.
 */
export async function queueChatNotice(tx: Tx, draft: NotificationDraft & { bookingId: string }, now = new Date()): Promise<string> {
  const [unread] = await tx
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.userId, draft.userId), eq(notifications.bookingId, draft.bookingId), eq(notifications.type, draft.type), isNull(notifications.readAt)))
    .limit(1)
    .for("update");
  if (!unread) return (await queueNotifications(tx, [draft], now))[0]!;
  await tx
    .update(notifications)
    .set({ params: draft.params ?? {}, createdAt: now, pushStatus: "pending", pushAttempts: 0, pushTriedAt: null })
    .where(eq(notifications.id, unread.id));
  afterCommit(() => pushSoon([unread.id]));
  return unread.id;
}

/** In a request: once the response has gone (Next `after`). Elsewhere (scripts, tests): now. */
async function pushSoon(ids: string[]): Promise<void> {
  try {
    after(() => sendNotificationPushes(ids));
    return;
  } catch {
    // outside a request scope
  }
  await sendNotificationPushes(ids);
}

export type BookingEventNotice = {
  bookingId: string;
  /** The `booking_events.event` just written. */
  event: string;
  actor: ActorType;
  /** The event's payload: offered / previous mechanic, amounts, distance, minutes, attempts. */
  payload?: Record<string, unknown> | null;
  /** More values for the text (the offer's seconds). */
  extra?: NotificationParams;
  now?: Date;
};

const str = (value: unknown) => (typeof value === "string" ? value : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Staff alerts go to active staff who may see this booking: `booking.view`, its city in their scope (AC-T01). */
async function staffForBooking(tx: Tx, city: string | null): Promise<string[]> {
  const rows = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .innerJoin(staffMembers, eq(staffMembers.userId, profiles.id))
    .innerJoin(rolePermissions, and(eq(rolePermissions.staffRole, staffMembers.staffRole), eq(rolePermissions.permission, "booking.view")))
    .where(
      and(
        eq(profiles.role, "admin"),
        isNull(profiles.deletedAt),
        eq(staffMembers.isActive, true),
        city === null
          ? sql`JSON_LENGTH(${staffMembers.cities}) = 0`
          : or(sql`JSON_LENGTH(${staffMembers.cities}) = 0`, sql`JSON_CONTAINS(${staffMembers.cities}, JSON_QUOTE(${city}))`),
      ),
    );
  return rows.map((r) => r.id);
}

/**
 * The rows for a booking event (rules: lib/notifications/rules.ts), inside the event's
 * transaction, after its own changes (so "assigned" names the new technician).
 */
export async function notifyBookingEvent(tx: Tx, e: BookingEventNotice): Promise<string[]> {
  if (!mayNotify(e.event, e.actor)) return [];
  const payload = e.payload ?? {};
  const [b] = await tx
    .select({
      id: bookings.id,
      code: bookings.code,
      customerId: bookings.customerId,
      mechanicId: bookings.mechanicId,
      city: bookings.city,
      source: bookings.source,
      scheduledDate: bookings.scheduledDate,
      timeSlot: bookings.timeSlot,
      address: bookings.addressSnapshot,
      totalDuePaise: bookings.totalDuePaise,
      serviceEn: serviceCategories.nameEn,
      serviceHi: serviceCategories.nameHi,
      mechanicName: profiles.fullName,
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .leftJoin(profiles, eq(profiles.id, bookings.mechanicId))
    .where(eq(bookings.id, e.bookingId))
    .limit(1);
  if (!b) return [];

  const attempts = num(payload.attempts);
  const notices = noticesFor(e.event, {
    actor: e.actor,
    hasMechanic: b.mechanicId !== null,
    locked: attempts !== null && attempts >= MAX_OTP_ATTEMPTS,
    payOnline: payload.method === "razorpay",
  });
  const admins = notices.some((n) => n.to === "admins") ? await staffForBooking(tx, b.city) : [];
  const to = (recipient: Recipient): string[] => {
    const one = (id: string | null) => (id ? [id] : []);
    if (recipient === "customer") return [b.customerId];
    if (recipient === "mechanic") return one(b.mechanicId);
    if (recipient === "offered_mechanic") return one(str(payload.mechanicId));
    if (recipient === "previous_mechanic") return one(str(payload.previousMechanicId));
    return admins;
  };

  // Estimates and scrap offers: their total; a refund: what went back; the end of a visit: what is due.
  const amount =
    e.event === "estimate_submitted" || e.event === "estimate_approved" || e.event.startsWith("scrap_")
      ? num(payload.totalPaise)
      : e.event === "refunded"
        ? num(payload.amountPaise)
        : b.totalDuePaise;
  // For the offer only: how far the technician was at arrival is not for the customer's notice (P8-T19).
  const distanceM = e.event === "offer_sent" ? num(payload.distanceM) : null;
  const minutes = num(payload.minutesWaiting);
  const params: NotificationParams = {
    code: b.code,
    service_en: b.serviceEn,
    service_hi: b.serviceHi,
    date: b.scheduledDate,
    slot: b.timeSlot,
    area: b.address.area || b.address.city,
    ...(b.mechanicName ? { name: b.mechanicName } : {}),
    ...(amount !== null ? { amountPaise: amount } : {}),
    ...(distanceM !== null ? { distance: formatDistance(distanceM) } : {}),
    ...(minutes !== null ? { minutes } : {}),
    ...(attempts !== null ? { attempts } : {}),
    ...e.extra,
  };
  const drafts: NotificationDraft[] = notices.flatMap((n) => to(n.to).map((userId) => ({ userId, type: n.type, params, bookingId: b.id })));

  // Status SMS instead of the push for customers push can't reach (P6-T10, 05 §3.1). A customer
  // who opted in to WhatsApp gets that instead of the SMS, with the SMS as its fallback (P9-T05, 05 §3.3).
  // Technicians who opted in get their job updates on WhatsApp too, besides the push (P9-T06).
  const sms: SmsDraft[] = [];
  for (const draft of drafts) {
    if (draft.userId !== b.customerId) {
      const partnerTemplate = partnerWhatsAppTemplateFor(draft.type);
      if (partnerTemplate && (await optedInToWhatsApp(tx, draft.userId, partnerTemplate, "whatsapp_partner_updates_enabled"))) {
        sms.push({ userId: draft.userId, template: partnerTemplate, bookingId: b.id, channel: "whatsapp" });
      }
      continue;
    }
    const template = smsTemplateFor(draft.type);
    if (!template) continue;
    const bySms = await customerWantsSms(tx, b.customerId, b.source, template);
    if (bySms) draft.push = false;
    if (isWhatsAppTemplate(template) && (await optedInToWhatsApp(tx, b.customerId, template, "whatsapp_status_updates_enabled"))) {
      sms.push({ userId: b.customerId, template, bookingId: b.id, channel: "whatsapp", fallbackSms: bySms });
    } else if (bySms) {
      sms.push({ userId: b.customerId, template, bookingId: b.id });
    }
  }
  const ids = await queueNotifications(tx, drafts, e.now);
  await queueSms(tx, sms, e.now);
  return ids;
}

/** The user opted in to WhatsApp updates, staff left this kind on, and the template is set up (05 §3.3). */
async function optedInToWhatsApp(
  tx: Tx,
  userId: string,
  template: WhatsAppTemplate,
  key: "whatsapp_status_updates_enabled" | "whatsapp_partner_updates_enabled",
): Promise<boolean> {
  if (!whatsAppReady(template)) return false;
  const [setting] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
  if (!resolveSetting(key, setting?.value)) return false;
  const [profile] = await tx.select({ optIn: profiles.whatsappOptInAt }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  return wantsWhatsApp({ enabled: true, optedIn: profile?.optIn != null, ready: true });
}

async function customerWantsSms(tx: Tx, customerId: string, source: BookingSource, template: SmsTemplate): Promise<boolean> {
  if (!smsReady(template)) return false;
  const [setting] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "sms_status_updates_enabled")).limit(1);
  const [sub] = await tx
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, customerId), eq(pushSubscriptions.app, "customer")))
    .limit(1);
  return wantsSms({ source, hasPush: sub !== undefined, enabled: resolveSetting("sms_status_updates_enabled", setting?.value), ready: true });
}

// ── Sending ──────────────────────────────────────────────────────────────────

type Deps = { keys?: VapidKeys | null; fetchImpl?: typeof fetch; now?: Date };
export type PushOutcome = { sent: number; failed: number; skipped: number };

type Row = {
  id: string;
  userId: string;
  type: string;
  params: NotificationParams;
  bookingId: string | null;
  pushAttempts: number;
  createdAt: Date;
  locale: Locale;
};

function loadRows(where: SQL | undefined, limit?: number): Promise<Row[]> {
  const q = requireDb()
    .select({
      id: notifications.id,
      userId: notifications.userId,
      type: notifications.type,
      params: notifications.params,
      bookingId: notifications.bookingId,
      pushAttempts: notifications.pushAttempts,
      createdAt: notifications.createdAt,
      locale: profiles.preferredLocale,
    })
    .from(notifications)
    .innerJoin(profiles, eq(profiles.id, notifications.userId))
    .where(where)
    .orderBy(notifications.createdAt);
  return limit ? q.limit(limit) : q;
}

const unsent = inArray(notifications.pushStatus, ["pending", "failed"]);

/** The push for these rows (those not sent yet), right now. Never throws. */
export async function sendNotificationPushes(ids: string[], deps: Deps = {}): Promise<PushOutcome> {
  if (ids.length === 0) return { sent: 0, failed: 0, skipped: 0 };
  try {
    return await deliver(await loadRows(and(inArray(notifications.id, ids), unsent)), deps);
  } catch (error) {
    console.error("[push] sending notifications failed", error instanceof Error ? error.message : error);
    return { sent: 0, failed: 0, skipped: 0 };
  }
}

/**
 * Cron `send-pending-push` (every 5 min): rows still `pending` a minute after they were made, and
 * `failed` ones whose last try is 2 min old — fewer than 5 tries, at most 12 h old; up to 200,
 * in groups of 20, and it stops starting groups after 60 s.
 */
export async function retryPendingPushes(deps: Deps & { budgetMs?: number } = {}): Promise<PushOutcome> {
  const now = deps.now ?? new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const rows = await loadRows(
    and(
      unsent,
      lt(notifications.pushAttempts, MAX_PUSH_ATTEMPTS),
      gte(notifications.createdAt, ago(RETRY_MAX_AGE_MS)),
      lte(notifications.createdAt, ago(RETRY_GRACE_MS)),
      or(isNull(notifications.pushTriedAt), lt(notifications.pushTriedAt, ago(RETRY_GAP_MS))),
    ),
    RETRY_BATCH,
  );
  const total: PushOutcome = { sent: 0, failed: 0, skipped: 0 };
  const started = Date.now();
  for (let i = 0; i < rows.length && Date.now() - started < (deps.budgetMs ?? RETRY_BUDGET_MS); i += RETRY_CHUNK) {
    const done = await deliver(rows.slice(i, i + RETRY_CHUNK), { ...deps, now });
    total.sent += done.sent;
    total.failed += done.failed;
    total.skipped += done.skipped;
  }
  return total;
}

async function setStatus(ids: string[], status: "sent" | "failed" | "skipped") {
  if (ids.length) await requireDb().update(notifications).set({ pushStatus: status }).where(inArray(notifications.id, ids));
}

/**
 * Claims each row's try (attempts + 1, conditional on the count we read and on no try in the last
 * 2 min, so the inline send and the cron never make the same try twice), then sends it to every
 * subscription of its recipient.
 * sent: one phone took it · failed: every phone failed (retry) · skipped: push off, no phone, too late.
 */
async function deliver(rows: Row[], { keys = readVapidKeys(), fetchImpl, now = new Date() }: Deps): Promise<PushOutcome> {
  const db = requireDb();
  const mine: Row[] = [];
  for (const row of rows) {
    const [claim] = await db
      .update(notifications)
      .set({ pushAttempts: sql`${notifications.pushAttempts} + 1`, pushTriedAt: now })
      .where(
        and(
          eq(notifications.id, row.id),
          eq(notifications.pushAttempts, row.pushAttempts),
          unsent,
          or(isNull(notifications.pushTriedAt), lt(notifications.pushTriedAt, new Date(now.getTime() - RETRY_GAP_MS))),
        ),
      );
    if (claim.affectedRows === 1) mine.push(row);
  }
  const out: PushOutcome = { sent: 0, failed: 0, skipped: 0 };
  if (mine.length === 0) return out;

  if (!keys) {
    await setStatus(mine.map((r) => r.id), "skipped"); // push is off here (05 §5)
    return { ...out, skipped: mine.length };
  }
  const vapid = keys;
  const skipped: string[] = [];
  const live: { row: Row; type: NotificationType; ttl: number }[] = [];
  for (const row of mine) {
    if (!isNotificationType(row.type)) {
      skipped.push(row.id);
      continue;
    }
    const age = Math.max(0, Math.floor((now.getTime() - row.createdAt.getTime()) / 1000));
    const ttl = noticeTtlSeconds(row.type, row.params) - age;
    if (ttl <= 0) skipped.push(row.id);
    else live.push({ row, type: row.type, ttl });
  }

  const userIds = [...new Set(live.map((l) => l.row.userId))];
  const subs = userIds.length
    ? await db
        .select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
        .from(pushSubscriptions)
        .where(inArray(pushSubscriptions.userId, userIds))
    : [];
  const messages = { en: await loadMessages("en"), hi: await loadMessages("hi") };
  const overrides = await activeTemplateOverrides();

  const sent: string[] = [];
  const failed: string[] = [];
  const gone = new Set<string>();
  const used = new Set<string>();
  await Promise.all(
    live.map(async ({ row, type, ttl }) => {
      const targets = subs.filter((s) => s.userId === row.userId);
      if (targets.length === 0) {
        skipped.push(row.id);
        return;
      }
      // The staff-edited text when there is one (AC-T08).
      const text = noticeText(type, row.params, row.locale, messages[row.locale], overrides.get(type));
      const topic = noticeTopic(type, row.bookingId, row.params);
      const message = pushMessage({ ...text, navigate: siteUrl(noticePath(type, row.bookingId, row.locale, row.params)), lang: row.locale, tag: topic });
      const results = await Promise.all(
        targets.map(async (target): Promise<PushResult> => {
          let result: PushResult;
          try {
            result = await sendPush(vapid, target, message, { ttlSeconds: ttl, urgency: noticeUrgency(type), topic }, { fetchImpl, now: now.getTime() });
          } catch (error) {
            console.error("[push] could not build the push", type, error instanceof Error ? error.message : error);
            result = { ok: false, gone: false, status: null };
          }
          if (result.ok) used.add(target.id);
          else if (result.gone) gone.add(target.id);
          return result;
        }),
      );
      if (results.some((r) => r.ok)) sent.push(row.id);
      else if (results.every((r) => !r.ok && r.gone)) skipped.push(row.id);
      else failed.push(row.id);
    }),
  );

  if (gone.size) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, [...gone]));
  if (used.size) await db.update(pushSubscriptions).set({ lastUsedAt: now }).where(inArray(pushSubscriptions.id, [...used]));
  await setStatus(sent, "sent");
  await setStatus(failed, "failed");
  await setStatus(skipped, "skipped");
  if (failed.length) console.error("[push] notifications not delivered, will retry", failed.length);
  out.sent = sent.length;
  out.failed = failed.length;
  out.skipped = skipped.length;
  return out;
}
