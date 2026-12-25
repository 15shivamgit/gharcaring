import { boolean, date, datetime, index, int, mysqlEnum, mysqlTable, smallint, tinyint, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { addresses } from "./addresses";
import { serviceCategories } from "./catalog";
import { customerPlanMethods, customerPlanStatuses } from "./enums";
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

/*
 * A plan bought for one of the customer's addresses (P9-T08, 06 §18.2), with the plan's terms
 * copied at purchase. `pending` while the Razorpay order is open; `active` once paid (Checkout,
 * webhook, or staff recording UPI / cash). Receipt number: `GCP-` + the id's last 8 characters.
 */
export const customerPlans = mysqlTable(
  "customer_plans",
  {
    id: uuidColumn("id").primaryKey(),
    customerId: uuidColumn("customer_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    planId: uuidColumn("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    addressId: uuidColumn("address_id")
      .notNull()
      .references(() => addresses.id, { onDelete: "restrict" }),
    // The snapshot: what the customer paid for, whatever staff change on the plan later.
    categoryId: uuidColumn("category_id")
      .notNull()
      .references(() => serviceCategories.id, { onDelete: "restrict" }),
    nameEn: varchar("name_en", { length: 80 }).notNull(),
    nameHi: varchar("name_hi", { length: 80 }).notNull(),
    visits: tinyint("visits", { unsigned: true }).notNull(),
    months: tinyint("months", { unsigned: true }).notNull(),
    pricePaise: int("price_paise", { unsigned: true }).notNull(),
    technicianPayPaise: int("technician_pay_paise", { unsigned: true }).notNull(),
    status: mysqlEnum("status", customerPlanStatuses).notNull(),
    visitsUsed: tinyint("visits_used", { unsigned: true }).notNull().default(0),
    // IST days, set when paid; the plan is valid through ends_on.
    startsOn: date("starts_on", { mode: "string" }),
    endsOn: date("ends_on", { mode: "string" }),
    // Cron plan-reminders (P9-T10, 06 §18.4): visit reminders handled so far (k + 1), and "ends soon".
    visitRemindersSent: tinyint("visit_reminders_sent", { unsigned: true }).notNull().default(0),
    endRemindedAt: datetime("end_reminded_at", { mode: "date", fsp: 3 }),
    method: mysqlEnum("method", customerPlanMethods).notNull(),
    razorpayOrderId: asciiVarchar("razorpay_order_id", { length: 40 }),
    razorpayPaymentId: asciiVarchar("razorpay_payment_id", { length: 40 }).unique(),
    // Staff's UPI reference for a phone sale.
    reference: varchar("reference", { length: 40 }),
    soldBy: uuidColumn("sold_by").references(() => profiles.id, { onDelete: "set null" }),
    paidAt: datetime("paid_at", { mode: "date", fsp: 3 }),
    createdAt: createdAt(),
  },
  (t) => [
    index("customer_plans_customer_idx").on(t.customerId, t.status),
    index("customer_plans_address_idx").on(t.addressId, t.categoryId, t.status),
    index("customer_plans_order_idx").on(t.razorpayOrderId),
  ],
);

export type CustomerPlan = typeof customerPlans.$inferSelect;
