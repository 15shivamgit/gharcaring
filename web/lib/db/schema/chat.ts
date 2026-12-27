import { datetime, index, mysqlEnum, mysqlTable, primaryKey, smallint, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { asciiChar, createdAt, updatedAt, uuidColumn } from "./columns";
import { chatReportReasons, chatSenders } from "./enums";
import { profiles } from "./profiles";
import { bookings } from "./bookings";
import { files } from "./files";

const dt = (name: string) => datetime(name, { mode: "date", fsp: 3 });

/*
 * In-app chat (P9-T11, 06 §19, ADR-042): one chat per booking between its customer and its assigned
 * technician. Rows are inserted by `sendChatMessage` / `sendChatPhoto` (lib/services/chat.ts) only.
 */
export const bookingMessages = mysqlTable(
  "booking_messages",
  {
    // uuidv7, so ids sort by time (the poll's `after`).
    id: uuidColumn("id").primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    senderId: uuidColumn("sender_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    senderRole: mysqlEnum("sender_role", chatSenders).notNull(),
    // The booking's technician when it was sent: a technician reads only their own (06 §19.1).
    mechanicId: uuidColumn("mechanic_id").references(() => profiles.id, { onDelete: "set null" }),
    // Made in the browser; unique with the sender, so a retried send stores the message once.
    clientId: asciiChar("client_id", { length: 36 }).notNull(),
    // Plain text; empty for a photo without words (P9-T12).
    body: varchar("body", { length: 1000 }).notNull(),
    // P9-T12 (06 §19.4): the message's one photo (kind `chat_photo`) and its size from the header, so
    // the thumbnail's space is kept before it loads.
    photoFileId: uuidColumn("photo_file_id").references(() => files.id, { onDelete: "restrict" }),
    photoWidth: smallint("photo_width", { unsigned: true }),
    photoHeight: smallint("photo_height", { unsigned: true }),
    // P9-T13 (06 §19.5): hidden by staff — the two sides get neither text nor photo.
    hiddenAt: dt("hidden_at"),
    hiddenBy: uuidColumn("hidden_by").references(() => profiles.id, { onDelete: "set null" }),
    hiddenReason: varchar("hidden_reason", { length: 200 }),
    // Reported by the other side: the only one who can, so a message has at most one report.
    reportedAt: dt("reported_at"),
    reportReason: mysqlEnum("report_reason", chatReportReasons),
    reportCheckedAt: dt("report_checked_at"),
    reportCheckedBy: uuidColumn("report_checked_by").references(() => profiles.id, { onDelete: "set null" }),
    // The sender's account was erased: the text is empty and the photo gone.
    deletedAt: dt("deleted_at"),
    // Last hidden, shown again or deleted. Later than the booking's other ones, so an open panel's
    // poll (`since`) never misses a change.
    changedAt: dt("changed_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("booking_messages_booking_idx").on(t.bookingId, t.id),
    index("booking_messages_booking_changed_idx").on(t.bookingId, t.changedAt),
    index("booking_messages_reported_idx").on(t.reportedAt),
    uniqueIndex("booking_messages_sender_client_uq").on(t.senderId, t.clientId),
    // One message per photo; also the read rule's lookup (lib/data/files.ts).
    uniqueIndex("booking_messages_photo_uq").on(t.photoFileId),
  ],
);

export type BookingMessage = typeof bookingMessages.$inferSelect;

/** How far each party has read a booking's chat (06 §19.1). */
export const bookingChatReads = mysqlTable(
  "booking_chat_reads",
  {
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    lastReadId: uuidColumn("last_read_id").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.userId] })],
);

/**
 * "Block" in the chat (P9-T14, 06 §19.6, ADR-042): the customer or the technician stopped the chat
 * with the other. One row per pair and side; while either exists, the pair's chats are closed in
 * every booking and dispatch doesn't match them. Only the side that blocked undoes it, which deletes
 * the row. Written by lib/services/chat-block.ts only.
 */
export const chatBlocks = mysqlTable(
  "chat_blocks",
  {
    id: uuidColumn("id").primaryKey(),
    customerId: uuidColumn("customer_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    // The technician.
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    blockedBy: mysqlEnum("blocked_by", chatSenders).notNull(),
    // The booking whose chat it was made in.
    bookingId: uuidColumn("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("chat_blocks_pair_uq").on(t.customerId, t.mechanicId, t.blockedBy),
    index("chat_blocks_mechanic_idx").on(t.mechanicId),
  ],
);

export type ChatBlock = typeof chatBlocks.$inferSelect;
