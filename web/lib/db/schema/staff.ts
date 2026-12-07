import { boolean, index, json, mysqlEnum, mysqlTable, primaryKey, varchar, type AnyMySqlColumn } from "drizzle-orm/mysql-core";
import { createdAt, updatedAt, uuidColumn } from "./columns";
import { staffRoles } from "./enums";
import { profiles } from "./profiles";

/**
 * Staff role and city scope of an admin (AC-T01, ADR-021, 09 §2). `profiles.role = 'admin'` marks
 * staff; this row says what they may do and where. No row, or `is_active` off → no permissions.
 */
export const staffMembers = mysqlTable(
  "staff_members",
  {
    userId: uuidColumn("user_id")
      .primaryKey()
      .references(() => profiles.id, { onDelete: "restrict" }),
    staffRole: mysqlEnum("staff_role", staffRoles).notNull(),
    /** Service-area cities this person works in; empty = every city. */
    cities: json("cities").$type<string[]>().notNull(),
    isActive: boolean("is_active").notNull().default(true),
    invitedBy: uuidColumn("invited_by").references((): AnyMySqlColumn => profiles.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("staff_members_role_idx").on(t.staffRole, t.isActive)],
);

/** The permission matrix (09 §2), seeded by migration from `lib/auth/permissions.ts`. */
export const rolePermissions = mysqlTable(
  "role_permissions",
  {
    staffRole: mysqlEnum("staff_role", staffRoles).notNull(),
    permission: varchar("permission", { length: 40 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.staffRole, t.permission] })],
);

export type StaffMember = typeof staffMembers.$inferSelect;
