import { datetime, index, int, mysqlEnum, mysqlTable, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { uuidColumn } from "./columns";
import { ledgerEntryTypes } from "./enums";
import { mechanics } from "./mechanics";
import { bookings, payments } from "./bookings";

/**
 * What GharCare and a partner technician owe each other (P7-T04, 03-data-model §mechanic_ledger).
 * Balance = SUM(amount_paise): > 0 GharCare owes the technician, < 0 the technician owes GharCare.
 * Job entries are written only by `postJobLedger` (lib/services/ledger.ts), in the transaction
 * that makes the booking paid; in-house technicians never get entries (ADR-028).
 */
export const mechanicLedger = mysqlTable(
  "mechanic_ledger",
  {
    id: uuidColumn("id").primaryKey(),
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    bookingId: uuidColumn("booking_id").references(() => bookings.id, { onDelete: "restrict" }),
    // The payment that paid the booking (job entries); null for payouts and adjustments.
    paymentId: uuidColumn("payment_id").references(() => payments.id, { onDelete: "restrict" }),
    entryType: mysqlEnum("entry_type", ledgerEntryTypes).notNull(),
    amountPaise: int("amount_paise").notNull(),
    // Commission: the percent applied ("20%"); payouts / adjustments: staff text (P7-T06).
    note: varchar("note", { length: 200 }),
    // The money's time (capture), set by the service so earnings group by the right day.
    createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex("mechanic_ledger_payment_type_uq").on(t.paymentId, t.entryType),
    index("mechanic_ledger_mechanic_created_idx").on(t.mechanicId, t.createdAt),
    index("mechanic_ledger_booking_idx").on(t.bookingId),
  ],
);

export type LedgerEntry = typeof mechanicLedger.$inferSelect;
