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
    // Map pin (P4-T03); required on the customer's form from P4-T04, older addresses may lack it.
    lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }),
    lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }),
    // P4-T04: saved without a pin on purpose (no map on the customer's phone, or typed in by
    // staff) — bookable, with the booking flag `location_unconfirmed`. A pin clears it.
    locationUnconfirmed: boolean("location_unconfirmed").notNull().default(false),
    isDefault: boolean("is_default").notNull().default(false),
    deletedAt: datetime("deleted_at", { mode: "date", fsp: 3 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("addresses_user_idx").on(t.userId, t.deletedAt)],
);

export type Address = typeof addresses.$inferSelect;
