import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, invoices, profiles, type AddressSnapshot, type Invoice } from "@/lib/db/schema";
import type { PaymentStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/*
 * Who may read a booking's invoice (P7-T07, 03-data-model §3a): the booking's customer, and staff
 * with `payment.view` in the booking's city. Anyone else is told NOT_FOUND, like a booking that
 * doesn't exist, so ids can't be probed.
 */

export type InvoiceAccess = {
  bookingId: string;
  paymentStatus: PaymentStatus;
  customer: { name: string | null; address: AddressSnapshot };
  /** Null when the booking has none yet (unpaid, or paid before invoices existed). */
  invoice: Invoice | null;
};

export function canReadInvoice(actor: Actor, booking: { customerId: string; city: string | null }): boolean {
  return actor.userId === booking.customerId || hasPermission(actor, "payment.view", booking.city);
}

export async function getInvoiceAccess(actor: Actor, bookingId: string): Promise<InvoiceAccess> {
  const [row] = await requireDb()
    .select({
      id: bookings.id,
      customerId: bookings.customerId,
      city: bookings.city,
      paymentStatus: bookings.paymentStatus,
      address: bookings.addressSnapshot,
      name: profiles.fullName,
    })
    .from(bookings)
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!row || !canReadInvoice(actor, row)) throw new AppError("NOT_FOUND");
  const [invoice] = await requireDb().select().from(invoices).where(eq(invoices.bookingId, bookingId)).limit(1);
  return { bookingId, paymentStatus: row.paymentStatus, customer: { name: row.name, address: row.address }, invoice: invoice ?? null };
}

/** The invoice number shown on the booking pages (their own read checks already ran). */
export async function invoiceNumberOf(bookingId: string): Promise<string | null> {
  const [row] = await requireDb().select({ number: invoices.number }).from(invoices).where(eq(invoices.bookingId, bookingId)).limit(1);
  return row?.number ?? null;
}
