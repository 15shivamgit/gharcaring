import { index, mysqlEnum, mysqlTable, primaryKey, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { asciiChar, createdAt, updatedAt, uuidColumn } from "./columns";
import { chatSenders } from "./enums";
import { profiles } from "./profiles";
import { bookings } from "./bookings";

/*
 * In-app chat (P9-T11, 06 §19, ADR-042): one chat per booking between its customer and its assigned
 * technician. Rows are inserted by `sendChatMessage` (lib/services/chat.ts) only.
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
    body: varchar("body", { length: 1000 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("booking_messages_booking_idx").on(t.bookingId, t.id),
    uniqueIndex("booking_messages_sender_client_uq").on(t.senderId, t.clientId),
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
