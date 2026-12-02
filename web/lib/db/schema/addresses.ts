import { boolean, datetime, decimal, index, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { asciiChar, createdAt, updatedAt, uuidColumn } from "./columns";
import { profiles } from "./profiles";

/**
 * Saved addresses (03-data-model §3 `addresses`). One default per user, enforced in
 * lib/data/addresses.ts. Soft-deleted (`deleted_at`) because bookings will reference them;
 * a booking also keeps its own `address_snapshot`.
 */
export const addresses = mysqlTable(
  "addresses",
  {
    id: uuidColumn("id").primaryKey(),
    userId: uuidColumn("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    label: varchar("label", { length: 40 }).notNull(),
    line1: varchar("line1", { length: 255 }).notNull(),
    area: varchar("area", { length: 120 }).notNull(),
    landmark: varchar("landmark", { length: 120 }),
    city: varchar("city", { length: 64 }).notNull(),
    pincode: asciiChar("pincode", { length: 6 }).notNull(),
    // Map pin (Phase 4); nullable until then.
    lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }),
    lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }),
    isDefault: boolean("is_default").notNull().default(false),
    deletedAt: datetime("deleted_at", { mode: "date", fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("addresses_user_idx").on(t.userId, t.deletedAt)],
);

export type Address = typeof addresses.$inferSelect;
