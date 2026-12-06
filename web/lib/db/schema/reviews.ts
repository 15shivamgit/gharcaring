import { sql } from "drizzle-orm";
import { boolean, check, index, json, mysqlTable, tinyint, varchar } from "drizzle-orm/mysql-core";
import { createdAt, updatedAt, uuidColumn } from "./columns";
import { profiles } from "./profiles";
import { mechanics } from "./mechanics";
import { bookings } from "./bookings";

/**
 * The customer's rating of the technician, one per booking (03-data-model §3 `reviews`, rules in
 * 06 §14). Written only by `submitReview` / `setReviewHidden` (lib/services/reviews.ts), which
 * recompute `mechanics.rating_avg` / `rating_count` from the visible rows in the same transaction.
 */
export const reviews = mysqlTable(
  "reviews",
  {
    bookingId: uuidColumn("booking_id")
      .primaryKey()
      .references(() => bookings.id, { onDelete: "restrict" }),
    customerId: uuidColumn("customer_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    rating: tinyint("rating", { unsigned: true }).notNull(),
    // Tag keys from 06 §14 (labels live in messages/*.json); [] when none.
    tags: json("tags").$type<string[]>().notNull(),
    comment: varchar("comment", { length: 500 }),
    isHidden: boolean("is_hidden").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("reviews_mechanic_created_idx").on(t.mechanicId, t.createdAt),
    // Unqualified on purpose: a `table`.`column` inside CHECK is not portable to MariaDB.
    check("reviews_rating_range", sql.raw("`rating` BETWEEN 1 AND 5")),
  ],
);

export type Review = typeof reviews.$inferSelect;
