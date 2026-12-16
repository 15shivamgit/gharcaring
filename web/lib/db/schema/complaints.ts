import { bigint, datetime, index, json, mysqlEnum, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { createdAt, updatedAt, uuidColumn } from "./columns";
import { complaintCategories, complaintEventKinds, complaintStatuses } from "./enums";
import { profiles } from "./profiles";
import { bookings } from "./bookings";

/**
 * A customer's complaint about a finished visit, one per booking (P8-T03, 06 §15). Written only by
 * lib/services/complaints.ts; the technician and city are copied from the booking when raised.
 */
export const complaints = mysqlTable(
  "complaints",
  {
    id: uuidColumn("id").primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: "restrict" }),
    raisedBy: uuidColumn("raised_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    mechanicId: uuidColumn("mechanic_id").references(() => profiles.id, { onDelete: "set null" }),
    // The booking's city (staff scope); null like a booking without one = every scope.
    city: varchar("city", { length: 64 }),
    category: mysqlEnum("category", complaintCategories).notNull(),
    // Emptied when the customer's account is erased (guides/05 §5.1).
    description: varchar("description", { length: 1000 }).notNull(),
    // Up to 3 `files` ids of kind complaint_photo.
    photoFileIds: json("photo_file_ids").$type<string[]>().notNull(),
    status: mysqlEnum("status", complaintStatuses).notNull().default("open"),
    assigneeId: uuidColumn("assignee_id").references(() => profiles.id, { onDelete: "set null" }),
    resolutionNote: varchar("resolution_note", { length: 1000 }),
    resolvedBy: uuidColumn("resolved_by").references(() => profiles.id, { onDelete: "set null" }),
    resolvedAt: datetime("resolved_at", { mode: "date", fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("complaints_status_created_idx").on(t.status, t.createdAt),
    index("complaints_mechanic_created_idx").on(t.mechanicId, t.createdAt),
    index("complaints_raised_by_idx").on(t.raisedBy),
  ],
);

/** The complaint's timeline: append-only, written in the same transaction as each change. */
export const complaintEvents = mysqlTable(
  "complaint_events",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    complaintId: uuidColumn("complaint_id")
      .notNull()
      .references(() => complaints.id, { onDelete: "cascade" }),
    actorId: uuidColumn("actor_id").references(() => profiles.id, { onDelete: "set null" }),
    event: mysqlEnum("event", complaintEventKinds).notNull(),
    fromStatus: mysqlEnum("from_status", complaintStatuses),
    toStatus: mysqlEnum("to_status", complaintStatuses),
    note: varchar("note", { length: 1000 }),
    createdAt: createdAt(),
  },
  (t) => [index("complaint_events_complaint_idx").on(t.complaintId, t.id)],
);

export type Complaint = typeof complaints.$inferSelect;
export type ComplaintEvent = typeof complaintEvents.$inferSelect;
