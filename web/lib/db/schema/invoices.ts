import { datetime, int, json, mysqlTable } from "drizzle-orm/mysql-core";
import { asciiChar, asciiVarchar, uuidColumn } from "./columns";
import { bookings, payments } from "./bookings";
import type { InvoiceDetails } from "../../invoices/details";

/**
 * Invoices (P7-T07, FR-C-20, 03-data-model §invoices): one per paid booking, issued by
 * `issueInvoice` (lib/services/invoices.ts) in the transaction that makes the booking paid.
 * `details` is frozen at issue; the customer's name and address are read when the PDF is made.
 */
export const invoices = mysqlTable("invoices", {
  id: uuidColumn("id").primaryKey(),
  bookingId: uuidColumn("booking_id")
    .notNull()
    .unique()
    .references(() => bookings.id, { onDelete: "restrict" }),
  paymentId: uuidColumn("payment_id")
    .notNull()
    .references(() => payments.id, { onDelete: "restrict" }),
  // GC/INV/2026-27/00001
  number: asciiVarchar("number", { length: 32 }).notNull().unique(),
  financialYear: asciiChar("financial_year", { length: 7 }).notNull(),
  seq: int("seq", { unsigned: true }).notNull(),
  amountPaise: int("amount_paise", { unsigned: true }).notNull(),
  details: json("details").$type<InvoiceDetails>().notNull(),
  // When the money was received.
  issuedAt: datetime("issued_at", { mode: "date", fsp: 3 }).notNull(),
});

export type Invoice = typeof invoices.$inferSelect;

/** Per financial year: the last invoice number used (same counter as booking_code_counters). */
export const invoiceCounters = mysqlTable("invoice_counters", {
  financialYear: asciiChar("financial_year", { length: 7 }).primaryKey(),
  lastSeq: int("last_seq", { unsigned: true }).notNull().default(0),
});
