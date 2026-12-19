import { CRON_JOBS, CRON_JOB_NAMES, type CronJob } from "@/lib/cron/jobs";

/*
 * Integrations health (AC-T16, 09 §6.8): the green / amber / red (or "off") of each line, worked out
 * from what the page reads. Pure, so the rules are tested without a database.
 */

export type HealthState = "green" | "amber" | "red" | "off";

/** Hostinger's limit per request; a job taking over half of it is a warning. */
export const REQUEST_LIMIT_MS = 120_000;
export const SLOW_RUN_MS = REQUEST_LIMIT_MS / 2;
/** A job is late when it hasn't started for this many intervals. */
export const LATE_FACTOR = 1.5;
export const DB_LIMIT_BYTES = 3 * 1024 ** 3;
export const SMS_PENDING_LATE_MS = 15 * 60_000;
export const WEBHOOK_QUIET_MS = 7 * 24 * 60 * 60_000;
export const MAPS_ERRORS_RED = 20;

export type CronRunRow = {
  job: string;
  lastStartedAt: Date;
  lastFinishedAt: Date | null;
  lastStatus: "running" | "ok" | "error";
  lastDurationMs: number | null;
  lastError: string | null;
};

export type CronReason = "never" | "stuck" | "late" | "failed" | "slow" | "running" | "ok";
export type CronHealth = { job: CronJob; everyMinutes: number; run: CronRunRow | null; state: HealthState; reason: CronReason };

export function cronHealth(job: CronJob, run: CronRunRow | null, now: Date): CronHealth {
  const everyMinutes = CRON_JOBS[job].everyMinutes;
  const base = { job, everyMinutes, run };
  if (!run) return { ...base, state: "red", reason: "never" };
  const since = now.getTime() - run.lastStartedAt.getTime();
  if (run.lastStatus === "running" && since > REQUEST_LIMIT_MS) return { ...base, state: "red", reason: "stuck" };
  if (since > everyMinutes * 60_000 * LATE_FACTOR) return { ...base, state: "red", reason: "late" };
  if (run.lastStatus === "error") return { ...base, state: "red", reason: "failed" };
  if (run.lastStatus === "running") return { ...base, state: "green", reason: "running" };
  if ((run.lastDurationMs ?? 0) > SLOW_RUN_MS) return { ...base, state: "amber", reason: "slow" };
  return { ...base, state: "green", reason: "ok" };
}

/** Every known job, in the registry's order, with its row (or none yet). */
export function cronBoard(runs: CronRunRow[], now: Date): CronHealth[] {
  const byJob = new Map(runs.map((r) => [r.job, r]));
  return CRON_JOB_NAMES.map((job) => cronHealth(job, byJob.get(job) ?? null, now));
}

export type SmsInput = { enabled: boolean; configured: boolean; lastSentAt: Date | null; failed24h: number; oldestPendingAt: Date | null };
export type SmsReason = "off" | "notConfigured" | "stuckPending" | "manyFailures" | "someFailures" | "ok";

export function smsHealth(s: SmsInput, now: Date): { state: HealthState; reason: SmsReason } {
  if (!s.enabled) return { state: "off", reason: "off" };
  if (!s.configured) return { state: "amber", reason: "notConfigured" };
  if (s.oldestPendingAt && now.getTime() - s.oldestPendingAt.getTime() > SMS_PENDING_LATE_MS) return { state: "red", reason: "stuckPending" };
  if (s.failed24h >= 5) return { state: "red", reason: "manyFailures" };
  if (s.failed24h > 0) return { state: "amber", reason: "someFailures" };
  return { state: "green", reason: "ok" };
}

export type RazorpayInput = { configured: boolean; webhookSecret: boolean; lastWebhookAt: Date | null };
export type RazorpayReason = "off" | "noWebhookSecret" | "quiet" | "ok";

export function razorpayHealth(r: RazorpayInput, now: Date): { state: HealthState; reason: RazorpayReason } {
  if (!r.configured) return { state: "off", reason: "off" };
  if (!r.webhookSecret) return { state: "red", reason: "noWebhookSecret" };
  if (!r.lastWebhookAt || now.getTime() - r.lastWebhookAt.getTime() > WEBHOOK_QUIET_MS) return { state: "amber", reason: "quiet" };
  return { state: "green", reason: "ok" };
}

export function databaseHealth(bytes: number, limit = DB_LIMIT_BYTES): { state: HealthState; percent: number } {
  const percent = Math.round((bytes / limit) * 1000) / 10;
  return { state: percent >= 90 ? "red" : percent >= 70 ? "amber" : "green", percent };
}

export type MapsReason = "notConfigured" | "manyErrors" | "someErrors" | "ok";

export function mapsHealth(m: { configured: boolean; errorsToday: number }): { state: HealthState; reason: MapsReason } {
  if (!m.configured) return { state: "amber", reason: "notConfigured" };
  if (m.errorsToday >= MAPS_ERRORS_RED) return { state: "red", reason: "manyErrors" };
  if (m.errorsToday > 0) return { state: "amber", reason: "someErrors" };
  return { state: "green", reason: "ok" };
}

/** How many lines are red (the dashboard's "Needs attention"). */
export function redCount(states: HealthState[]): number {
  return states.filter((s) => s === "red").length;
}

/** The red lines by name (`SMS`, `cron dispatch`…), for the ops alert (P8-T08); empty = all fine. */
export function redItems(h: { cron: CronHealth[]; sms: { state: HealthState }; razorpay: { state: HealthState }; database: { state: HealthState }; maps: { state: HealthState } }): string[] {
  const items = h.cron.filter((c) => c.state === "red").map((c) => `cron ${c.job}`);
  if (h.sms.state === "red") items.push("SMS");
  if (h.razorpay.state === "red") items.push("Razorpay");
  if (h.database.state === "red") items.push("database");
  if (h.maps.state === "red") items.push("maps");
  return items;
}
