import { bigint, index, json, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { createdAt, uuidColumn } from "./columns";
import { profiles } from "./profiles";

/**
 * Who on the staff did what (03-data-model §3 `admin_audit_log`). Append-only: written by every
 * admin service function in the same transaction as the change (lib/services/audit.ts).
 */
export const adminAuditLog = mysqlTable(
  "admin_audit_log",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    adminId: uuidColumn("admin_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    /** Dotted verb, e.g. `booking.cancel`, `setting.update`, `category.create`. */
    action: varchar("action", { length: 60 }).notNull(),
    targetTable: varchar("target_table", { length: 60 }).notNull(),
    targetId: varchar("target_id", { length: 36 }),
    payload: json("payload").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("admin_audit_log_created_idx").on(t.createdAt),
    index("admin_audit_log_admin_idx").on(t.adminId, t.id),
    index("admin_audit_log_target_idx").on(t.targetTable, t.targetId),
  ],
);

export type AdminAuditEntry = typeof adminAuditLog.$inferSelect;
