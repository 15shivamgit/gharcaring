import { datetime, index, mysqlEnum, mysqlTable } from "drizzle-orm/mysql-core";
import { createdAt, uuidColumn } from "./columns";
import { referralStatuses } from "./enums";
import { profiles } from "./profiles";
import { bookings } from "./bookings";
import { coupons } from "./coupons";

/*
 * Referrals (P9-T02, 06 §17.2, ADR-040): a new customer used a friend's `REF…` code on their first
 * booking. Deleted when that booking is cancelled; `rewarded` / `capped` once it is paid.
 */
export const referrals = mysqlTable(
  "referrals",
  {
    id: uuidColumn("id").primaryKey(),
    referrerId: uuidColumn("referrer_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    // Referred once: unique.
    refereeId: uuidColumn("referee_id")
      .notNull()
      .unique()
      .references(() => profiles.id, { onDelete: "restrict" }),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: "restrict" }),
    status: mysqlEnum("status", referralStatuses).notNull().default("pending"),
    rewardCouponId: uuidColumn("reward_coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    rewardedAt: datetime("rewarded_at", { mode: "date", fsp: 3 }),
  },
  (t) => [index("referrals_referrer_rewarded_idx").on(t.referrerId, t.rewardedAt)],
);

export type Referral = typeof referrals.$inferSelect;
