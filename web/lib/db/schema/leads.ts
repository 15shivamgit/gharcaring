import { datetime, index, json, mysqlEnum, mysqlTable, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { createdAt, updatedAt, uuidColumn } from "./columns";
import { leadSources, leadStatuses, leadTypes, type SubscriberChannel } from "./enums";
import { profiles } from "./profiles";
import { bookings } from "./bookings";
import { mechanics } from "./mechanics";
import { serviceCategories } from "./catalog";

/**
 * Enquiries from the public forms (AC-T23, 09 §6.7b, §8): contact, call-back requests, partner
 * enquiries, bulk/AMC and (P4-T05) "notify me" from outside our areas. `city` scopes it like a
 * booking; no city → every staff member's scope.
 */
export const leads = mysqlTable(
  "leads",
  {
    id: uuidColumn("id").primaryKey(),
    type: mysqlEnum("type", leadTypes).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    /** E.164, "+91…". */
    phone: varchar("phone", { length: 16 }).notNull(),
    email: varchar("email", { length: 120 }),
    city: varchar("city", { length: 64 }),
    message: varchar("message", { length: 1000 }),
    serviceId: uuidColumn("service_id").references(() => serviceCategories.id, { onDelete: "set null" }),
    source: mysqlEnum("source", leadSources).notNull(),
    utm: json("utm").$type<Record<string, string>>(),
    status: mysqlEnum("status", leadStatuses).notNull().default("new"),
    assigneeId: uuidColumn("assignee_id").references(() => profiles.id, { onDelete: "set null" }),
    followUpAt: datetime("follow_up_at", { mode: "date", fsp: 3 }),
    convertedBookingId: uuidColumn("converted_booking_id").references(() => bookings.id, { onDelete: "set null" }),
    convertedMechanicId: uuidColumn("converted_mechanic_id").references(() => mechanics.id, { onDelete: "set null" }),
    closedReason: varchar("closed_reason", { length: 200 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("leads_status_idx").on(t.status, t.followUpAt),
    index("leads_created_idx").on(t.createdAt),
    index("leads_phone_idx").on(t.phone),
  ],
);

/** Staff notes on a lead. Never edited or deleted. */
export const leadNotes = mysqlTable(
  "lead_notes",
  {
    id: uuidColumn("id").primaryKey(),
    leadId: uuidColumn("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    authorId: uuidColumn("author_id").references(() => profiles.id, { onDelete: "set null" }),
    body: varchar("body", { length: 1000 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("lead_notes_lead_idx").on(t.leadId, t.createdAt)],
);

/** Marketing opt-ins (WhatsApp / SMS / email) with when and where consent was given. One row per phone. */
export const marketingSubscribers = mysqlTable(
  "marketing_subscribers",
  {
    id: uuidColumn("id").primaryKey(),
    userId: uuidColumn("user_id").references(() => profiles.id, { onDelete: "set null" }),
    phone: varchar("phone", { length: 16 }),
    email: varchar("email", { length: 120 }),
    channels: json("channels").$type<SubscriberChannel[]>().notNull(),
    consentAt: datetime("consent_at", { mode: "date", fsp: 3 }).notNull(),
    source: varchar("source", { length: 32 }).notNull(),
    unsubscribedAt: datetime("unsubscribed_at", { mode: "date", fsp: 3 }),
    unsubscribedBy: uuidColumn("unsubscribed_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("marketing_subscribers_phone_uq").on(t.phone), index("marketing_subscribers_consent_idx").on(t.consentAt)],
);

export type Lead = typeof leads.$inferSelect;
export type LeadNote = typeof leadNotes.$inferSelect;
export type MarketingSubscriber = typeof marketingSubscribers.$inferSelect;
