import { datetime, mysqlEnum, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { appLocales, userRoles } from "./enums";
import { user } from "./auth";

/** App profile for every login (03-data-model §3 `profiles`). `id` = Better Auth `user.id`. */
export const profiles = mysqlTable("profiles", {
  id: uuidColumn("id")
    .primaryKey()
    .references(() => user.id, { onDelete: "restrict" }),
  // null until the user picks a role (setRole, once). Admin is never self-assignable.
  role: mysqlEnum("role", userRoles),
  fullName: varchar("full_name", { length: 120 }),
  // E.164, copied from user.phone_number
  phone: asciiVarchar("phone", { length: 16 }).notNull().unique(),
  // FK to `files` is added with the files table (P1-T06).
  avatarFileId: uuidColumn("avatar_file_id"),
  preferredLocale: mysqlEnum("preferred_locale", appLocales).notNull().default("en"),
  consentVersion: varchar("consent_version", { length: 20 }),
  consentAt: datetime("consent_at", { mode: "date", fsp: 3 }),
  deletedAt: datetime("deleted_at", { mode: "date", fsp: 3 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type Profile = typeof profiles.$inferSelect;
