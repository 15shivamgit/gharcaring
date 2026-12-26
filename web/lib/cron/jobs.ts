/*
 * The Hostinger cron jobs and how often each is set to run (03-data-model §7). Integrations health
 * (AC-T16, 09 §6.8) calls a job late when it hasn't started for 1.5 × its interval. If the host only
 * allows 5-minute crons (P0-T13), change the 1-minute ones here to match the hPanel schedule.
 */

export const CRON_JOBS = {
  dispatch: { everyMinutes: 1 },
  broadcasts: { everyMinutes: 1 },
  "stale-online-mechanics": { everyMinutes: 5 },
  "booking-reminders": { everyMinutes: 5 },
  "unassigned-alert": { everyMinutes: 5 },
  "send-pending-push": { everyMinutes: 5 },
  "cms-publish": { everyMinutes: 5 },
  "ops-watch": { everyMinutes: 15 },
  "report-rollup": { everyMinutes: 15 },
  "dispatch-future": { everyMinutes: 24 * 60 },
  "purge-location-data": { everyMinutes: 24 * 60 },
  "anonymise-deleted-users": { everyMinutes: 24 * 60 },
  "plan-reminders": { everyMinutes: 24 * 60 },
  "chat-cleanup": { everyMinutes: 24 * 60 },
  "data-retention": { everyMinutes: 24 * 60 },
  "db-backup": { everyMinutes: 7 * 24 * 60 },
} as const satisfies Record<string, { everyMinutes: number }>;

export type CronJob = keyof typeof CRON_JOBS;
export const CRON_JOB_NAMES = Object.keys(CRON_JOBS) as CronJob[];
