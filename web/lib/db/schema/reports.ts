import { date, datetime, int, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar } from "./columns";

/**
 * Report summary tables (P8-T14, 09 §6.7, 03 §`funnel_daily`). Written only by
 * lib/services/reports.ts (cron `report-rollup`); read by staff with `reports.view`.
 */

/** Visitor-days per IST day and service that reached each funnel stage. A day is rebuilt whole. */
export const funnelDaily = mysqlTable(
  "funnel_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    service: varchar("service", { length: 80 }).notNull(),
    /** '' = not known yet (the wizard learns the city at step 3). */
    city: varchar("city", { length: 80 }).notNull().default(""),
    source: varchar("source", { length: 80 }).notNull().default(""),
    locale: varchar("locale", { length: 8 }).notNull().default(""),
    viewed: int("viewed", { unsigned: true }).notNull(),
    step1: int("step1", { unsigned: true }).notNull(),
    step2: int("step2", { unsigned: true }).notNull(),
    step3: int("step3", { unsigned: true }).notNull(),
    confirmed: int("confirmed", { unsigned: true }).notNull(),
  },
  (t) => [primaryKey({ name: "funnel_daily_pk", columns: [t.day, t.service, t.city, t.source, t.locale] })],
);

/** Which days of a summary report are built, and when. */
export const reportRollups = mysqlTable(
  "report_rollups",
  {
    report: asciiVarchar("report", { length: 40 }).notNull(),
    day: date("day", { mode: "string" }).notNull(),
    refreshedAt: datetime("refreshed_at", { mode: "date", fsp: 3 }).notNull(),
  },
  (t) => [primaryKey({ name: "report_rollups_pk", columns: [t.report, t.day] })],
);

export type FunnelDailyRow = typeof funnelDaily.$inferSelect;
