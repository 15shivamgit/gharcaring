import "server-only";
import { and, count, eq, gte, max, min, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { cronRuns, integrationCounters, smsMessages, webhookEvents } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { getSetting } from "@/lib/data/settings";
import { readSmsConfig } from "@/lib/sms/config";
import { readRazorpayConfig } from "@/lib/payments/config";
import { getMapsProvider } from "@/lib/maps";
import { todayIST } from "@/lib/utils/dates";
import { cronBoard, databaseHealth, mapsHealth, razorpayHealth, redCount, smsHealth, type CronHealth, type HealthState } from "@/lib/admin/health";

/*
 * Integrations health (AC-T16, 09 §6.8), `settings.edit`: what the page and the dashboard's
 * "Needs attention" read. Keys are only ever "configured / not configured", never shown.
 */

export type IntegrationsHealth = {
  cron: CronHealth[];
  sms: ReturnType<typeof smsHealth> & { lastSentAt: Date | null; failed24h: number };
  razorpay: ReturnType<typeof razorpayHealth> & { lastWebhookAt: Date | null; mode: "test" | "live" | null };
  database: ReturnType<typeof databaseHealth> & { bytes: number };
  maps: ReturnType<typeof mapsHealth> & { errorsToday: number };
  red: number;
};

export async function getIntegrationsHealth(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<IntegrationsHealth> {
  if (!hasPermission(actor, "settings.edit")) throw new AppError("FORBIDDEN");
  return readIntegrationsHealth(now);
}

/** The same, for the system itself (the `ops-watch` cron and the monitor's check, P8-T08). Never shown to visitors. */
export async function readIntegrationsHealth(now = new Date()): Promise<IntegrationsHealth> {
  const db = requireDb();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000);
  const [runs, [smsLast], [smsFailed], [smsPending], [hook], [size], [maps], smsEnabled] = await Promise.all([
    db.select().from(cronRuns),
    db.select({ at: max(smsMessages.sentAt) }).from(smsMessages).where(and(eq(smsMessages.status, "sent"), eq(smsMessages.channel, "sms"))),
    db.select({ n: count() }).from(smsMessages).where(and(eq(smsMessages.status, "failed"), eq(smsMessages.channel, "sms"), gte(smsMessages.createdAt, dayAgo))),
    db.select({ at: min(smsMessages.createdAt) }).from(smsMessages).where(and(eq(smsMessages.status, "pending"), eq(smsMessages.channel, "sms"))),
    db.select({ at: max(webhookEvents.receivedAt) }).from(webhookEvents).where(eq(webhookEvents.provider, "razorpay")),
    db.execute(sql`SELECT COALESCE(SUM(data_length + index_length), 0) AS bytes FROM information_schema.tables WHERE table_schema = DATABASE()`).then(
      ([rows]) => rows as unknown as { bytes: number | string }[],
    ),
    db
      .select({ n: integrationCounters.count })
      .from(integrationCounters)
      .where(and(eq(integrationCounters.day, todayIST(now)), eq(integrationCounters.name, "maps"))),
    getSetting("sms_status_updates_enabled"),
  ]);
  const razorpayConfig = readRazorpayConfig();
  const bytes = Number(size?.bytes ?? 0);
  const errorsToday = maps?.n ?? 0;
  const sms = {
    ...smsHealth({ enabled: smsEnabled, configured: readSmsConfig() !== null, lastSentAt: smsLast?.at ?? null, failed24h: smsFailed?.n ?? 0, oldestPendingAt: smsPending?.at ?? null }, now),
    lastSentAt: smsLast?.at ?? null,
    failed24h: smsFailed?.n ?? 0,
  };
  const razorpay = {
    ...razorpayHealth({ configured: razorpayConfig !== null, webhookSecret: Boolean(razorpayConfig?.webhookSecret), lastWebhookAt: hook?.at ?? null }, now),
    lastWebhookAt: hook?.at ?? null,
    mode: razorpayConfig?.mode ?? null,
  };
  const database = { ...databaseHealth(bytes), bytes };
  const mapsLine = { ...mapsHealth({ configured: getMapsProvider() !== null, errorsToday }), errorsToday };
  const cron = cronBoard(runs, now);
  const states: HealthState[] = [...cron.map((c) => c.state), sms.state, razorpay.state, database.state, mapsLine.state];
  return { cron, sms, razorpay, database, maps: mapsLine, red: redCount(states) };
}

/** The dashboard's "N integrations need attention" (0 without `settings.edit`). */
export async function countRedIntegrations(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<number> {
  if (!hasPermission(actor, "settings.edit")) return 0;
  return (await getIntegrationsHealth(actor, { now })).red;
}
