import { date, datetime, index, int, mysqlEnum, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { cronRunStatuses, privacyRequestChannels, privacyRequestStatuses, privacyRequestTypes } from "./enums";
import { profiles } from "./profiles";

/**
 * A DPDP request that came to staff by phone, WhatsApp, email, in person or letter (AC-T16, 09 §6.8).
 * Written only by lib/services/privacy-requests.ts; due 30 days after it was received.
 */
export const privacyRequests = mysqlTable(
  "privacy_requests",
  {
    id: uuidColumn("id").primaryKey(),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    type: mysqlEnum("type", privacyRequestTypes).notNull(),
    channel: mysqlEnum("channel", privacyRequestChannels).notNull(),
    details: varchar("details", { length: 1000 }).notNull().default(""),
    status: mysqlEnum("status", privacyRequestStatuses).notNull().default("open"),
    dueAt: datetime("due_at", { mode: "date", fsp: 3 }).notNull(),
    createdBy: uuidColumn("created_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    handledBy: uuidColumn("handled_by").references(() => profiles.id, { onDelete: "restrict" }),
    resolution: varchar("resolution", { length: 1000 }),
    completedAt: datetime("completed_at", { mode: "date", fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("privacy_requests_status_due_idx").on(t.status, t.dueAt), index("privacy_requests_user_idx").on(t.userId)],
);

export type PrivacyRequest = typeof privacyRequests.$inferSelect;

/** The last run of each `/api/cron/<job>` (AC-T16), written by lib/cron/run.ts; read by Integrations health. */
export const cronRuns = mysqlTable("cron_runs", {
  job: asciiVarchar("job", { length: 40 }).primaryKey(),
  lastStartedAt: datetime("last_started_at", { mode: "date", fsp: 3 }).notNull(),
  lastFinishedAt: datetime("last_finished_at", { mode: "date", fsp: 3 }),
  lastStatus: mysqlEnum("last_status", cronRunStatuses).notNull(),
  lastDurationMs: int("last_duration_ms", { unsigned: true }),
  /** A short code (the error's name or AppError code), never data. */
  lastError: asciiVarchar("last_error", { length: 100 }),
});

export type CronRun = typeof cronRuns.$inferSelect;

/** Per-day counts of integration errors (AC-T16), e.g. `maps` = Ola calls that failed; `day` in IST. */
export const integrationCounters = mysqlTable(
  "integration_counters",
  {
    day: date("day", { mode: "string" }).notNull(),
    name: asciiVarchar("name", { length: 40 }).notNull(),
    count: int("count", { unsigned: true }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.name] })],
);
