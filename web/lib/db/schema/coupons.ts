import { boolean, date, index, int, json, mysqlEnum, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { couponKinds, type CouponKind } from "./enums";
import { profiles } from "./profiles";

/*
 * Coupons (P9-T01, 06 §17, ADR-040). Staff make them in Admin → Coupons; referral rewards
 * (P9-T02) are coupons with an `owner_id`. Uses are counted from `bookings.coupon_id`.
 */
export const coupons = mysqlTable(
  "coupons",
  {
    id: uuidColumn("id").primaryKey(),
    // Upper-case A–Z 0–9; staff codes never start with REF / RW (lib/coupons/rules.ts).
    code: asciiVarchar("code", { length: 20 }).notNull().unique(),
    kind: mysqlEnum("kind", couponKinds).notNull(),
    // Paise for `flat`, percent 1–100 for `percent`.
    value: int("value", { unsigned: true }).notNull(),
    maxDiscountPaise: int("max_discount_paise", { unsigned: true }),
    // [] = every repair service.
    categoryIds: json("category_ids").$type<string[]>().notNull(),
    validFrom: date("valid_from", { mode: "string" }), // IST day
    validUntil: date("valid_until", { mode: "string" }), // IST day, inclusive
    maxUses: int("max_uses", { unsigned: true }),
    firstBookingOnly: boolean("first_booking_only").notNull().default(false),
    // Referral rewards: only this customer may use it.
    ownerId: uuidColumn("owner_id").references(() => profiles.id, { onDelete: "cascade" }),
    active: boolean("active").notNull().default(true),
    note: varchar("note", { length: 200 }),
    createdBy: uuidColumn("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("coupons_owner_idx").on(t.ownerId)],
);

export type Coupon = typeof coupons.$inferSelect;

/** The rule a booking keeps (bookings.coupon), so later edits to the coupon don't change its price. */
export type CouponSnapshot = { code: string; kind: CouponKind; value: number; maxPaise: number | null };
