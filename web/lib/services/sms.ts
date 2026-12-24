import "server-only";
import { after } from "next/server";
import { and, eq, gte, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb, type Tx } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { afterCommit, withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookingOtps, bookings, profiles, serviceCategories, smsMessages, type AddressSnapshot } from "@/lib/db/schema";
import type { BookingStatus, SmsChannel, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import type { Locale } from "@/lib/i18n/config";
import { readSmsConfig, smsReady, smsTemplateId } from "@/lib/sms/config";
import { sendTemplate } from "@/lib/sms/msg91";
import { bookingSmsVars, isSmsTemplate, msg91Mobile, resendableTemplates, smsMaxAgeMs, type SmsFacts, type SmsTemplate, type SmsVars } from "@/lib/sms/templates";
import {
  isWhatsAppTemplate,
  readWhatsAppConfig,
  sendWhatsAppTemplate,
  whatsAppMaxAgeMs,
  whatsAppTemplateName,
  whatsAppValues,
  type WhatsAppFacts,
  type WhatsAppTemplate,
} from "@/lib/sms/whatsapp-updates";
import { writeAudit } from "./audit";
import { siteUrl } from "./push";

/*
 * Status SMS (P6-T10, FR-C-26, 05 §3.1). `sms_messages` is the outbox and the log, like
 * `notifications` for push: rows go in inside the transaction that writes the event, the SMS goes
 * after commit, and the cron `send-pending-push` retries what failed or never went. Each sent SMS
 * also writes the staff-only booking event `sms_sent` (template, row id; never the text).
 * WhatsApp booking updates (P9-T05, 05 §3.3) ride the same outbox with `channel = whatsapp`; one
 * MSG91 refuses goes as an SMS at once when `fallback_sms` is set, and is not tried again.
 */

export type SmsDraft = {
  userId: string;
  /** WhatsApp rows may also carry a partner template (P9-T06). */
  template: SmsTemplate | WhatsAppTemplate;
  bookingId?: string | null;
  /** Default `sms`. */
  channel?: SmsChannel;
  /** WhatsApp only: the SMS goes if MSG91 refuses it. */
  fallbackSms?: boolean;
};
export type SmsOutcome = { sent: number; failed: number; skipped: number };
type Env = Record<string, string | undefined>;
type Deps = { env?: Env; fetchImpl?: typeof fetch; now?: Date };

export const MAX_SMS_ATTEMPTS = 3;
/** Younger rows are still being sent inline. */
export const SMS_RETRY_GRACE_MS = 60_000;
/** A failed try waits this long before the next one. */
export const SMS_RETRY_GAP_MS = 2 * 60_000;
/** Staff can't send the same SMS of a booking twice within this time (a double tap). */
export const SMS_RESEND_GAP_MS = 60_000;
const RETRY_BATCH = 100;
const RETRY_BUDGET_MS = 60_000;
const MAX_AGE_MS = 12 * 60 * 60_000;

/** Inserts the rows inside the caller's transaction; the SMS goes once it has committed. */
export async function queueSms(tx: Tx, drafts: SmsDraft[], now = new Date()): Promise<string[]> {
  if (drafts.length === 0) return [];
  const rows = drafts.map((d) => ({
    id: uuidv7(),
    userId: d.userId,
    bookingId: d.bookingId ?? null,
    template: d.template,
    channel: d.channel ?? ("sms" as const),
    fallbackSms: d.channel === "whatsapp" && d.fallbackSms === true,
    createdAt: now,
  }));
  await tx.insert(smsMessages).values(rows);
  const ids = rows.map((r) => r.id);
  afterCommit(() => sendSoon(ids));
  return ids;
}

/** In a request: once the response has gone (Next `after`). Elsewhere (scripts, tests): now. */
async function sendSoon(ids: string[]): Promise<void> {
  try {
    after(() => sendSmsMessages(ids));
    return;
  } catch {
    // outside a request scope
  }
  await sendSmsMessages(ids);
}

// ── Staff resend ──────────────────────────────────────────────────────────────

/**
 * "Send SMS again" on the staff booking page (09 §6.1): one of the booking's templates that fits
 * its status now, to its customer, whatever the push / status-SMS rules say. Audit-logged.
 */
export async function resendBookingSms(actor: Actor, bookingId: string, template: string, { now = new Date() } = {}): Promise<string> {
  if (!hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
  if (!isUuid(bookingId)) throw new AppError("NOT_FOUND");
  if (!isSmsTemplate(template) || template === "partner_welcome") throw new AppError("VALIDATION", "template");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [b] = await tx
        .select({ id: bookings.id, status: bookings.status, customerId: bookings.customerId, mechanicId: bookings.mechanicId, city: bookings.city })
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .for("update");
      if (!b || !hasPermission(actor, "booking.assign", b.city)) throw new AppError("NOT_FOUND"); // another city's booking: not found (09 §2)
      if (!resendableTemplates(b.status, b.mechanicId !== null).includes(template)) throw new AppError("NOT_ALLOWED");
      if (!smsReady(template)) throw new AppError("SMS_NOT_CONFIGURED");
      const [recent] = await tx
        .select({ id: smsMessages.id })
        .from(smsMessages)
        .where(and(eq(smsMessages.bookingId, bookingId), eq(smsMessages.template, template), eq(smsMessages.channel, "sms"), gte(smsMessages.createdAt, new Date(now.getTime() - SMS_RESEND_GAP_MS))))
        .limit(1);
      if (recent) throw new AppError("SMS_RECENTLY_SENT");
      const [id] = await queueSms(tx, [{ userId: b.customerId, template, bookingId }], now);
      await writeAudit(tx, actor, { action: "booking.sms_resend", targetTable: "bookings", targetId: bookingId, payload: { template } });
      return id!;
    }),
  );
}

// ── Sending ───────────────────────────────────────────────────────────────────

const mechanicProfile = alias(profiles, "sms_mechanic");

type Row = {
  id: string;
  userId: string;
  template: string;
  channel: SmsChannel;
  fallbackSms: boolean;
  attempts: number;
  createdAt: Date;
  bookingId: string | null;
  phone: string;
  locale: Locale;
  code: string | null;
  status: BookingStatus | null;
  scheduledDate: string | null;
  timeSlot: TimeSlot | null;
  totalDuePaise: number | null;
  mechanicId: string | null;
  mechanicName: string | null;
  mechanicPhone: string | null;
  otp: string | null;
  serviceEn: string | null;
  serviceHi: string | null;
  address: AddressSnapshot | null;
};

function loadRows(where: SQL | undefined, limit?: number): Promise<Row[]> {
  const q = requireDb()
    .select({
      id: smsMessages.id,
      userId: smsMessages.userId,
      template: smsMessages.template,
      channel: smsMessages.channel,
      fallbackSms: smsMessages.fallbackSms,
      attempts: smsMessages.attempts,
      createdAt: smsMessages.createdAt,
      bookingId: smsMessages.bookingId,
      phone: profiles.phone,
      locale: profiles.preferredLocale,
      code: bookings.code,
      status: bookings.status,
      scheduledDate: bookings.scheduledDate,
      timeSlot: bookings.timeSlot,
      totalDuePaise: bookings.totalDuePaise,
      mechanicId: bookings.mechanicId,
      mechanicName: mechanicProfile.fullName,
      mechanicPhone: mechanicProfile.phone,
      otp: bookingOtps.otp,
      serviceEn: serviceCategories.nameEn,
      serviceHi: serviceCategories.nameHi,
      address: bookings.addressSnapshot,
    })
    .from(smsMessages)
    .innerJoin(profiles, eq(profiles.id, smsMessages.userId))
    .leftJoin(bookings, eq(bookings.id, smsMessages.bookingId))
    .leftJoin(mechanicProfile, eq(mechanicProfile.id, bookings.mechanicId))
    .leftJoin(bookingOtps, eq(bookingOtps.bookingId, smsMessages.bookingId))
    .leftJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(where)
    .orderBy(smsMessages.createdAt);
  return limit ? q.limit(limit) : q;
}

const unsent = inArray(smsMessages.status, ["pending", "failed"]);

/** The SMS for these rows (those not sent yet), right now. Never throws. */
export async function sendSmsMessages(ids: string[], deps: Deps = {}): Promise<SmsOutcome> {
  if (ids.length === 0) return { sent: 0, failed: 0, skipped: 0 };
  try {
    return await deliver(await loadRows(and(inArray(smsMessages.id, ids), unsent)), deps);
  } catch (error) {
    console.error("[sms] sending failed", error instanceof Error ? error.message : error);
    return { sent: 0, failed: 0, skipped: 0 };
  }
}

/**
 * From the cron `send-pending-push` (every 5 min): rows still `pending` a minute after they were
 * made and `failed` ones last tried 2+ min ago — fewer than 3 tries, at most 12 h old; up to 100,
 * and it stops after 60 s. Too-late ones (on the way: 30 min) are skipped when tried.
 */
export async function retryPendingSms(deps: Deps & { budgetMs?: number } = {}): Promise<SmsOutcome> {
  const now = deps.now ?? new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const rows = await loadRows(
    and(
      unsent,
      lt(smsMessages.attempts, MAX_SMS_ATTEMPTS),
      gte(smsMessages.createdAt, ago(MAX_AGE_MS)),
      lte(smsMessages.createdAt, ago(SMS_RETRY_GRACE_MS)),
      or(isNull(smsMessages.triedAt), lt(smsMessages.triedAt, ago(SMS_RETRY_GAP_MS))),
    ),
    RETRY_BATCH,
  );
  return deliver(rows, { ...deps, now }, deps.budgetMs ?? RETRY_BUDGET_MS);
}

/** The booking's values for a row, or the reason it can't go. */
function factsFor(row: Row, { cancelledOk = false } = {}): SmsFacts | string {
  if (!row.bookingId || !row.code || !row.status || !row.scheduledDate || !row.timeSlot) return "no_booking";
  if (row.status === "cancelled" && !cancelledOk) return "cancelled";
  return {
    code: row.code,
    date: row.scheduledDate,
    slot: row.timeSlot,
    link: siteUrl(`/track?code=${encodeURIComponent(row.code)}`),
    mechanicName: row.mechanicName,
    mechanicPhone: row.mechanicPhone,
    otp: row.otp,
    totalDuePaise: row.totalDuePaise ?? 0,
  };
}

/**
 * A WhatsApp row's values, or the reason it can't go. A technician's "cancelled" goes for a
 * cancelled booking; their "assigned" / "rescheduled" only while the job is still theirs.
 */
function whatsAppFactsFor(row: Row, template: WhatsAppTemplate): WhatsAppFacts | string {
  const facts = factsFor(row, { cancelledOk: template === "partner_job_cancelled" });
  if (typeof facts === "string") return facts;
  if ((template === "partner_job_assigned" || template === "partner_job_rescheduled") && row.mechanicId !== row.userId) return "not_theirs";
  return {
    ...facts,
    service: (row.locale === "hi" ? row.serviceHi : row.serviceEn) ?? "",
    area: row.address?.area || row.address?.city || "",
    jobLink: siteUrl(`/${row.locale}/partner/jobs/${row.bookingId}`),
  };
}

/** The variables for a row, or the reason it can't go. */
function varsFor(row: Row, template: SmsTemplate): SmsVars | string {
  if (template === "partner_welcome") return { link: siteUrl(`/${row.locale}/partner`) };
  const facts = factsFor(row);
  if (typeof facts === "string") return facts;
  return bookingSmsVars(template, facts) ?? "no_values";
}

/**
 * Claims each row's try (attempts + 1, only if nobody tried it in the last 2 min, so the inline
 * send and the cron never send it twice), then sends it.
 * sent: MSG91 took it · failed: retry later · skipped: SMS off, template off, too late, cancelled.
 * A WhatsApp row with `fallback_sms` that can't go (refused, or switched off meanwhile) gets its SMS
 * at once instead (same template and age), and is not tried again.
 */
async function deliver(rows: Row[], { env, fetchImpl, now = new Date() }: Deps, budgetMs = Infinity): Promise<SmsOutcome> {
  const db = requireDb();
  const out: SmsOutcome = { sent: 0, failed: 0, skipped: 0 };
  const config = readSmsConfig(env);
  const whatsApp = readWhatsAppConfig(env);
  const fallbacks: string[] = [];
  const started = Date.now();
  for (const row of rows) {
    if (Date.now() - started >= budgetMs) break;
    const [claim] = await db
      .update(smsMessages)
      .set({ attempts: sql`${smsMessages.attempts} + 1`, triedAt: now })
      .where(
        and(
          eq(smsMessages.id, row.id),
          eq(smsMessages.attempts, row.attempts),
          unsent,
          or(isNull(smsMessages.triedAt), lt(smsMessages.triedAt, new Date(now.getTime() - SMS_RETRY_GAP_MS))),
        ),
      );
    if (claim.affectedRows !== 1) continue;

    const finish = async (status: "sent" | "failed" | "skipped", fields: { error?: string | null; providerRef?: string | null; final?: boolean } = {}) => {
      await db
        .update(smsMessages)
        .set({
          status,
          error: fields.error ?? null,
          providerRef: fields.providerRef ?? null,
          ...(status === "sent" ? { sentAt: now } : {}),
          ...(fields.final ? { attempts: MAX_SMS_ATTEMPTS } : {}),
        })
        .where(eq(smsMessages.id, row.id));
      out[status]++;
    };
    /** The WhatsApp row's SMS instead, sent after this loop. */
    const fallBack = async (template: SmsTemplate) => {
      const id = uuidv7();
      await db.insert(smsMessages).values({ id, userId: row.userId, bookingId: row.bookingId, template, channel: "sms", createdAt: row.createdAt });
      fallbacks.push(id);
    };

    if (row.channel === "whatsapp") {
      if (!isWhatsAppTemplate(row.template)) {
        await finish("skipped", { error: "unknown_template" });
        continue;
      }
      const template = row.template;
      const name = whatsAppTemplateName(whatsApp, template, row.locale);
      if (!whatsApp || !name) {
        await finish("skipped", { error: "not_configured" });
        if (row.fallbackSms && isSmsTemplate(template)) await fallBack(template);
        continue;
      }
      if (now.getTime() - row.createdAt.getTime() > whatsAppMaxAgeMs(template)) {
        await finish("skipped", { error: "too_late" });
        continue;
      }
      const facts = whatsAppFactsFor(row, template);
      const values = typeof facts === "string" ? facts : (whatsAppValues(template, facts) ?? "no_values");
      if (typeof values === "string") {
        await finish("skipped", { error: values });
        continue;
      }
      const result = await sendWhatsAppTemplate(whatsApp, name, row.phone, values, { fetchImpl });
      if (!result.ok) {
        console.error(row.fallbackSms ? "[whatsapp] update not delivered, SMS instead" : "[whatsapp] update not delivered, will retry", template, result.error);
        await finish("failed", { error: result.error, final: row.fallbackSms });
        if (row.fallbackSms && isSmsTemplate(template)) await fallBack(template);
        continue;
      }
      await finish("sent", { providerRef: result.ref });
      if (row.bookingId) {
        await db.insert(bookingEvents).values({ bookingId: row.bookingId, actorType: "system", event: "whatsapp_sent", payload: { template, smsId: row.id } });
      }
      continue;
    }

    if (!isSmsTemplate(row.template)) {
      await finish("skipped", { error: "unknown_template" });
      continue;
    }
    const template = row.template;
    const templateId = smsTemplateId(config, template, row.locale);
    if (!config || !templateId) {
      await finish("skipped", { error: "not_configured" });
      continue;
    }
    if (now.getTime() - row.createdAt.getTime() > smsMaxAgeMs(template)) {
      await finish("skipped", { error: "too_late" });
      continue;
    }
    const vars = varsFor(row, template);
    if (typeof vars === "string") {
      await finish("skipped", { error: vars });
      continue;
    }

    const result = await sendTemplate(config.authKey, templateId, msg91Mobile(row.phone), vars, { fetchImpl });
    if (!result.ok) {
      console.error("[sms] not delivered, will retry", template, result.error);
      await finish("failed", { error: result.error });
      continue;
    }
    await finish("sent", { providerRef: result.ref });
    if (row.bookingId) {
      await db.insert(bookingEvents).values({ bookingId: row.bookingId, actorType: "system", event: "sms_sent", payload: { template, smsId: row.id } });
    }
  }
  if (fallbacks.length) {
    const more = await deliver(await loadRows(inArray(smsMessages.id, fallbacks)), { env, fetchImpl, now });
    out.sent += more.sent;
    out.failed += more.failed;
    out.skipped += more.skipped;
  }
  return out;
}
