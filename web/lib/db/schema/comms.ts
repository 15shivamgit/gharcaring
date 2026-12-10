import { datetime, index, int, json, mysqlEnum, mysqlTable, smallint, uniqueIndex, varchar, boolean } from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";
import { asciiVarchar, createdAt, uuidColumn } from "./columns";
import { broadcastStatuses, messageChannels } from "./enums";
import { profiles } from "./profiles";

const dt = (name: string) => datetime(name, { mode: "date", fsp: 3 });

/**
 * Notification templates (AC-T08, 09 §6.6 / §8): staff edits of the built-in texts, one row per
 * saved version. The built-in texts in messages/*.json stay the defaults; no rows = default. At most
 * one active version per event + channel (`active_key`). v1 writes `channel = push` (push + in-app).
 */
export const messageTemplates = mysqlTable(
  "message_templates",
  {
    id: uuidColumn("id").primaryKey(),
    // The notification type (lib/notifications/catalog.ts).
    event: asciiVarchar("event", { length: 40 }).notNull(),
    channel: mysqlEnum("channel", messageChannels).notNull().default("push"),
    titleEn: varchar("title_en", { length: 80 }).notNull(),
    titleHi: varchar("title_hi", { length: 80 }).notNull(),
    bodyEn: varchar("body_en", { length: 240 }).notNull(),
    bodyHi: varchar("body_hi", { length: 240 }).notNull(),
    variables: json("variables").$type<string[]>().notNull(),
    version: smallint("version", { unsigned: true }).notNull(),
    isActive: boolean("is_active").notNull().default(false),
    activeKey: varchar("active_key", { length: 60 }).generatedAlwaysAs(sql`IF(is_active, CONCAT(event, ':', channel), NULL)`, { mode: "stored" }),
    note: varchar("note", { length: 200 }),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("message_templates_active_uq").on(t.activeKey),
    uniqueIndex("message_templates_event_version_uq").on(t.event, t.channel, t.version),
  ],
);

export type MessageTemplate = typeof messageTemplates.$inferSelect;

export type BroadcastAudience = { to: "customers" | "partners"; cities: string[]; skills: string[] };

/**
 * Broadcasts (AC-T08, 09 §6.6): one message to an audience, now or at a time. The cron
 * `/api/cron/broadcasts` sends the due ones: one transaction locks the row, writes the in-app rows
 * and marks it `sent` (a failure rolls back, so it stays `scheduled`); the push goes after commit.
 */
export const broadcasts = mysqlTable(
  "broadcasts",
  {
    id: uuidColumn("id").primaryKey(),
    audience: json("audience").$type<BroadcastAudience>().notNull(),
    // Canonical audience text, for the 2-a-day limit.
    audienceKey: varchar("audience_key", { length: 255 }).notNull(),
    channel: mysqlEnum("channel", messageChannels).notNull().default("push"),
    titleEn: varchar("title_en", { length: 60 }).notNull(),
    titleHi: varchar("title_hi", { length: 60 }).notNull(),
    bodyEn: varchar("body_en", { length: 200 }).notNull(),
    bodyHi: varchar("body_hi", { length: 200 }).notNull(),
    link: varchar("link", { length: 200 }),
    scheduledAt: dt("scheduled_at").notNull(),
    status: mysqlEnum("status", broadcastStatuses).notNull().default("scheduled"),
    sentAt: dt("sent_at"),
    recipientsCount: int("recipients_count", { unsigned: true }),
    createdBy: uuidColumn("created_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    cancelledBy: uuidColumn("cancelled_by").references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [index("broadcasts_status_scheduled_idx").on(t.status, t.scheduledAt), index("broadcasts_audience_scheduled_idx").on(t.audienceKey, t.scheduledAt)],
);

export type Broadcast = typeof broadcasts.$inferSelect;
