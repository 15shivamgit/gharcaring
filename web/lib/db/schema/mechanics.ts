import {
  boolean,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  smallint,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { asciiChar, createdAt, updatedAt, uuidColumn } from "./columns";
import { documentStatuses, documentTypes, employmentTypes, idKinds, mechanicActionTypes, mechanicStatuses, timeSlots } from "./enums";
import { profiles } from "./profiles";
import { serviceCategories } from "./catalog";
import { files } from "./files";
import { stores } from "./stores";

/**
 * Technicians (03-data-model §3 `mechanics`). `id` = their profile id. Core columns for Phase 2;
 * documents, locations and the ledger arrive with their phases. Customers only ever see the
 * `mechanicPublic` subset (lib/data/mechanics.ts).
 */
export const mechanics = mysqlTable(
  "mechanics",
  {
    id: uuidColumn("id")
      .primaryKey()
      .references(() => profiles.id, { onDelete: "restrict" }),
    status: mysqlEnum("status", mechanicStatuses).notNull().default("draft"),
    employmentType: mysqlEnum("employment_type", employmentTypes).notNull().default("partner"),
    // Home hub of an in-house technician; null for partners (ADR-028, P3-T15).
    storeId: uuidColumn("store_id").references(() => stores.id, { onDelete: "restrict" }),
    experienceYears: tinyint("experience_years", { unsigned: true }),
    bio: text("bio"),
    baseCity: varchar("base_city", { length: 64 }),
    serviceRadiusKm: tinyint("service_radius_km", { unsigned: true }).notNull().default(8),
    // e.g. ["hi","en","mai"]; the app always writes an array.
    languages: json("languages").$type<string[]>().notNull(),
    // Which government ID the id_front/id_back photos show (P3-T01, ADR-017).
    idKind: mysqlEnum("id_kind", idKinds),
    upiId: varchar("upi_id", { length: 100 }),
    bankAccountName: varchar("bank_account_name", { length: 120 }),
    // Only the last 4 digits until Phase 7 (03-data-model `mechanics`).
    bankAccountNumberLast4: asciiChar("bank_account_number_last4", { length: 4 }),
    bankIfsc: asciiChar("bank_ifsc", { length: 11 }),
    isOnline: boolean("is_online").notNull().default(false),
    // When they last went online; null while offline. The stale job counts from here too (P4-T06).
    onlineSince: datetime("online_since", { mode: "date", fsp: 3 }),
    ratingAvg: decimal("rating_avg", { precision: 2, scale: 1, mode: "number" }).notNull().default(0),
    ratingCount: int("rating_count", { unsigned: true }).notNull().default(0),
    jobsCompleted: int("jobs_completed", { unsigned: true }).notNull().default(0),
    rejectionReason: text("rejection_reason"),
    // When the application last went to pending_review: the applications queue is oldest first (P3-T05).
    submittedAt: datetime("submitted_at", { mode: "date", fsp: 3 }),
    reviewedBy: uuidColumn("reviewed_by").references(() => profiles.id, { onDelete: "restrict" }),
    reviewedAt: datetime("reviewed_at", { mode: "date", fsp: 3 }),
    onboardedBy: uuidColumn("onboarded_by").references(() => profiles.id, { onDelete: "restrict" }),
    agreementVersion: varchar("agreement_version", { length: 20 }),
    agreementAcceptedAt: datetime("agreement_accepted_at", { mode: "date", fsp: 3 }),
    // Quality pause (AC-T06): no dispatch offers before this time; null or past = not paused.
    dispatchPausedUntil: datetime("dispatch_paused_until", { mode: "date", fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("mechanics_status_online_idx").on(t.status, t.isOnline)],
);

export type Mechanic = typeof mechanics.$inferSelect;

export const mechanicSkills = mysqlTable(
  "mechanic_skills",
  {
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    categoryId: uuidColumn("category_id")
      .notNull()
      .references(() => serviceCategories.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.mechanicId, t.categoryId] }), index("mechanic_skills_category_idx").on(t.categoryId)],
);

/**
 * Weekly working slots (P9-T03, 06 §3.1): one row per weekday + slot the technician does NOT work.
 * No rows = works every slot. `weekday` is 0 = Sunday … 6 = Saturday of the India date.
 */
export const mechanicWeeklyOff = mysqlTable(
  "mechanic_weekly_off",
  {
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    weekday: tinyint("weekday", { unsigned: true }).notNull(),
    timeSlot: mysqlEnum("time_slot", timeSlots).notNull(),
  },
  (t) => [primaryKey({ columns: [t.mechanicId, t.weekday, t.timeSlot] })],
);

/**
 * Onboarding documents (P3-T01, 03-data-model `mechanic_documents`): one current file per type,
 * stored privately under `mechanic-docs/<mechanic id>/` (kind `mechanic_doc`, owner + staff only).
 * Masked Aadhaar / Voter ID / DL / PAN photos only — never a full Aadhaar number (ADR-017).
 */
export const mechanicDocuments = mysqlTable(
  "mechanic_documents",
  {
    id: uuidColumn("id").primaryKey(),
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    docType: mysqlEnum("doc_type", documentTypes).notNull(),
    fileId: uuidColumn("file_id")
      .notNull()
      .references(() => files.id, { onDelete: "restrict" }),
    status: mysqlEnum("status", documentStatuses).notNull().default("pending"),
    reviewNote: text("review_note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("mechanic_documents_mechanic_type_uq").on(t.mechanicId, t.docType)],
);

export type MechanicDocument = typeof mechanicDocuments.$inferSelect;

/**
 * Last-known position (03-data-model `mechanic_locations`, P4-T06): one row per mechanic,
 * overwritten — not a history. Written by `updateMechanicLocation` at most every 30 s while they
 * are online; the stale job deletes it 24 h after they go offline. `updated_at` is set by the
 * service (the time of the fix it saved), not by the database.
 */
export const mechanicLocations = mysqlTable(
  "mechanic_locations",
  {
    mechanicId: uuidColumn("mechanic_id")
      .primaryKey()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }).notNull(),
    lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }).notNull(),
    // Degrees, 0–359.
    heading: smallint("heading", { unsigned: true }),
    accuracyM: smallint("accuracy_m", { unsigned: true }),
    updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull(),
  },
  // The dispatch bounding box (P4-T07).
  (t) => [index("mechanic_locations_lat_lng_idx").on(t.lat, t.lng)],
);

export type MechanicLocation = typeof mechanicLocations.$inferSelect;

/**
 * Quality actions history (AC-T06, 09 §6.3 / §8): warnings (the partner acknowledges them:
 * `seen_at`), pauses from dispatch (`until`), ending a pause early, suspend and reinstate.
 * Written only by lib/services/mechanic-quality.ts and `setMechanicStatus`, inside their transaction.
 */
export const mechanicActions = mysqlTable(
  "mechanic_actions",
  {
    id: uuidColumn("id").primaryKey(),
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    type: mysqlEnum("type", mechanicActionTypes).notNull(),
    reason: varchar("reason", { length: 500 }),
    until: datetime("until", { mode: "date", fsp: 3 }),
    createdBy: uuidColumn("created_by").references(() => profiles.id, { onDelete: "restrict" }),
    seenAt: datetime("seen_at", { mode: "date", fsp: 3 }),
    createdAt: createdAt(),
  },
  (t) => [index("mechanic_actions_mechanic_created_idx").on(t.mechanicId, t.createdAt)],
);

export type MechanicAction = typeof mechanicActions.$inferSelect;
