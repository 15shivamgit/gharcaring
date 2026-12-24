import { boolean, datetime, index, json, mysqlEnum, mysqlTable, tinyint, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { pushApps, pushStatuses, smsChannels, smsStatuses } from "./enums";
import { profiles } from "./profiles";
import { bookings } from "./bookings";

const dt = (name: string) => datetime(name, { mode: "date", fsp: 3 });

/** Values for a notification's `{placeholders}` (name, appliance, amount…). */
export type NotificationParams = Record<string, string | number>;

/**
 * In-app notifications, one per recipient (03-data-model §3). Title and body are translation keys,
 * rendered in the reader's language. Each row is also the outbox for its push copy: the services
 * insert it in the transaction that writes the booking event, and the push goes after commit (P6-T03).
 */
export const notifications = mysqlTable(
  "notifications",
  {
    id: uuidColumn("id").primaryKey(),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    type: asciiVarchar("type", { length: 40 }).notNull(),
    titleKey: asciiVarchar("title_key", { length: 100 }).notNull(),
    bodyKey: asciiVarchar("body_key", { length: 100 }).notNull(),
    params: json("params").$type<NotificationParams>().notNull(),
    bookingId: uuidColumn("booking_id").references(() => bookings.id, { onDelete: "restrict" }),
    readAt: dt("read_at"),
    pushStatus: mysqlEnum("push_status", pushStatuses).notNull().default("pending"),
    pushAttempts: tinyint("push_attempts", { unsigned: true }).notNull().default(0),
    pushTriedAt: dt("push_tried_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    index("notifications_push_status_created_idx").on(t.pushStatus, t.createdAt),
  ],
);

export type Notification = typeof notifications.$inferSelect;

/**
 * Web Push subscriptions (03-data-model §3): one per browser/app install. The endpoint is unique,
 * so a phone that signs in as someone else moves its subscription to them.
 */
export const pushSubscriptions = mysqlTable(
  "push_subscriptions",
  {
    id: uuidColumn("id").primaryKey(),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    endpoint: asciiVarchar("endpoint", { length: 1024 }).notNull().unique(),
    p256dh: asciiVarchar("p256dh", { length: 128 }).notNull(),
    auth: asciiVarchar("auth", { length: 64 }).notNull(),
    userAgent: varchar("user_agent", { length: 255 }),
    app: mysqlEnum("app", pushApps).notNull(),
    createdAt: createdAt(),
    // Last saved by the browser (each app start re-saves; the per-user cap keeps the newest).
    updatedAt: updatedAt(),
    // Last successful send (P6-T03).
    lastUsedAt: dt("last_used_at"),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId, t.updatedAt)],
);

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;

/**
 * Status SMS (P6-T10, 05 §3.1, 03-data-model §3): the outbox and the log. A service inserts the row
 * in the transaction that writes the booking event (or submits an assisted partner application);
 * the SMS goes after commit, and the cron `send-pending-push` retries. The text is never stored:
 * it is the DLT template, filled from the booking when it is sent.
 */
export const smsMessages = mysqlTable(
  "sms_messages",
  {
    id: uuidColumn("id").primaryKey(),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    bookingId: uuidColumn("booking_id").references(() => bookings.id, { onDelete: "restrict" }),
    template: asciiVarchar("template", { length: 40 }).notNull(),
    // P9-T05 (05 §3.3): a WhatsApp booking update rides the same outbox.
    channel: mysqlEnum("channel", smsChannels).notNull().default("sms"),
    // WhatsApp rows: the SMS goes instead if MSG91 refuses this one (the customer would have got it).
    fallbackSms: boolean("fallback_sms").notNull().default(false),
    status: mysqlEnum("status", smsStatuses).notNull().default("pending"),
    attempts: tinyint("attempts", { unsigned: true }).notNull().default(0),
    triedAt: dt("tried_at"),
    sentAt: dt("sent_at"),
    // MSG91's request id, to look a message up in their logs.
    providerRef: asciiVarchar("provider_ref", { length: 64 }),
    // Why the last try failed or was skipped (a short code, never the message).
    error: asciiVarchar("error", { length: 100 }),
    createdAt: createdAt(),
  },
  (t) => [
    index("sms_messages_status_created_idx").on(t.status, t.createdAt),
    index("sms_messages_booking_created_idx").on(t.bookingId, t.createdAt),
  ],
);

export type SmsMessage = typeof smsMessages.$inferSelect;
