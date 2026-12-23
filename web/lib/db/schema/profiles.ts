import { boolean, datetime, json, mysqlEnum, mysqlTable, varchar, type AnyMySqlColumn } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { appLocales, userRoles } from "./enums";
import { user } from "./auth";
import { files } from "./files";

/** App profile for every login (03-data-model §3 `profiles`). `id` = Better Auth `user.id`. */
export const profiles = mysqlTable("profiles", {
  id: uuidColumn("id")
    .primaryKey()
    .references(() => user.id, { onDelete: "restrict" }),
  // null until the user picks a role (setRole, once). Admin is never self-assignable.
  role: mysqlEnum("role", userRoles),
  fullName: varchar("full_name", { length: 120 }),
  // E.164, copied from user.phone_number. After anonymisation a 64-hex HMAC (P8-T02).
  phone: asciiVarchar("phone", { length: 64 }).notNull().unique(),
  // Current photo (P1-T06). Replaced only by setAvatar (lib/services/files.ts).
  avatarFileId: uuidColumn("avatar_file_id").references((): AnyMySqlColumn => files.id, {
    onDelete: "set null",
  }),
  preferredLocale: mysqlEnum("preferred_locale", appLocales).notNull().default("en"),
  // When they last picked a language themselves (picker, profile buttons, header toggle) — not
  // just onboarding in one. The partner app asks on first launch while it is null (FR-M-17, P3-T12).
  localeChosenAt: datetime("locale_chosen_at", { mode: "date", fsp: 3 }),
  consentVersion: varchar("consent_version", { length: 20 }),
  consentAt: datetime("consent_at", { mode: "date", fsp: 3 }),
  // Assisted booking (P2-T14, 06 §11): staff read the consent script on the call and ticked it.
  // The customer still accepts the privacy notice in the app at first login (consent_at).
  verbalConsentAt: datetime("verbal_consent_at", { mode: "date", fsp: 3 }),
  verbalConsentBy: uuidColumn("verbal_consent_by").references((): AnyMySqlColumn => profiles.id, { onDelete: "set null" }),
  // Opted in to booking / job updates on WhatsApp (P8-T01, guides/05 §5.2); null = off.
  whatsappOptInAt: datetime("whatsapp_opt_in_at", { mode: "date", fsp: 3 }),
  // Refer a friend (P9-T02, 06 §17.2): `REF` + 6, made the first time the customer opens /app/refer.
  referralCode: asciiVarchar("referral_code", { length: 9 }).unique(),
  // Customers CRM-lite (AC-T05, 09 §6.2). Tags: null = none. A blocked customer can't book.
  tags: json("tags").$type<string[]>(),
  isBlocked: boolean("is_blocked").notNull().default(false),
  blockedReason: varchar("blocked_reason", { length: 500 }),
  blockedBy: uuidColumn("blocked_by").references((): AnyMySqlColumn => profiles.id, { onDelete: "set null" }),
  blockedAt: datetime("blocked_at", { mode: "date", fsp: 3 }),
  // The user deleted their account (P8-T02, guides/05 §5.1); signing in within 30 days restores it.
  deletedAt: datetime("deleted_at", { mode: "date", fsp: 3 }),
  // When anonymiseDeletedUsers erased it (30 days after deleted_at).
  anonymisedAt: datetime("anonymised_at", { mode: "date", fsp: 3 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type Profile = typeof profiles.$inferSelect;
