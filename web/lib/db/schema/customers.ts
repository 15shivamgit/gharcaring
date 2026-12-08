import { index, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { createdAt, uuidColumn } from "./columns";
import { profiles } from "./profiles";

/** Internal staff notes on a customer (AC-T05, 09 §6.2, §8). Never edited or deleted. */
export const customerNotes = mysqlTable(
  "customer_notes",
  {
    id: uuidColumn("id").primaryKey(),
    customerId: uuidColumn("customer_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    authorId: uuidColumn("author_id").references(() => profiles.id, { onDelete: "set null" }),
    body: varchar("body", { length: 1000 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("customer_notes_customer_idx").on(t.customerId, t.createdAt)],
);

export type CustomerNote = typeof customerNotes.$inferSelect;
