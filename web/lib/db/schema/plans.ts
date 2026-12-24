import { boolean, index, int, mysqlTable, smallint, tinyint, varchar } from "drizzle-orm/mysql-core";
import { createdAt, updatedAt, uuidColumn } from "./columns";
import { serviceCategories } from "./catalog";
import { profiles } from "./profiles";

/*
 * AMC plans (P9-T07, 06 §18.1, ADR-041): yearly care packs staff offer in Admin → Plans. A sold
 * plan keeps its own snapshot (P9-T08), so editing a plan never changes what a buyer paid for.
 */
export const plans = mysqlTable(
  "plans",
  {
    id: uuidColumn("id").primaryKey(),
    nameEn: varchar("name_en", { length: 80 }).notNull(),
    nameHi: varchar("name_hi", { length: 80 }).notNull(),
    summaryEn: varchar("summary_en", { length: 300 }).notNull().default(""),
    summaryHi: varchar("summary_hi", { length: 300 }).notNull().default(""),
    categoryId: uuidColumn("category_id")
      .notNull()
      .references(() => serviceCategories.id, { onDelete: "restrict" }),
    // Visits with no visit fee, within `months` of the day it is paid.
    visits: tinyint("visits", { unsigned: true }).notNull(),
    months: tinyint("months", { unsigned: true }).notNull(),
    pricePaise: int("price_paise", { unsigned: true }).notNull(),
    // Credited to the partner for each plan visit completed; visits × this ≤ price.
    technicianPayPaise: int("technician_pay_paise", { unsigned: true }).notNull(),
    active: boolean("active").notNull().default(false),
    sortOrder: smallint("sort_order", { unsigned: true }).notNull().default(0),
    createdBy: uuidColumn("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("plans_category_idx").on(t.categoryId)],
);

export type Plan = typeof plans.$inferSelect;
