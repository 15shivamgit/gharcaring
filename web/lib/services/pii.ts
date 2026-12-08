import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, leads, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { requireCustomerInScope } from "@/lib/data/admin-customers";
import { requireLeadInScope } from "@/lib/data/admin-leads";
import { writeAudit } from "./audit";

/*
 * "Show" on a masked phone number (09 §2, AC-T02). Needs the record's view permission in its
 * city; every reveal writes a `pii.reveal` audit row naming whose number and from where.
 */

export async function revealBookingCustomerPhone(actor: Actor, bookingId: string): Promise<string> {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [row] = await db
    .select({ city: bookings.city, customerId: bookings.customerId, phone: profiles.phone })
    .from(bookings)
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!row || !hasPermission(actor, "booking.view", row.city)) throw new AppError("NOT_FOUND");
  await writeAudit(db, actor, { action: "pii.reveal", targetTable: "profiles", targetId: row.customerId, payload: { field: "phone", bookingId } });
  return row.phone;
}

/** "Show" on a masked number in the customers list or profile (AC-T05): `customer.view` in scope. */
export async function revealCustomerPhone(actor: Actor, customerId: string): Promise<string> {
  await requireCustomerInScope(actor, customerId);
  const db = requireDb();
  const [row] = await db.select({ phone: profiles.phone }).from(profiles).where(eq(profiles.id, customerId)).limit(1);
  await writeAudit(db, actor, { action: "pii.reveal", targetTable: "profiles", targetId: customerId, payload: { field: "phone", via: "customer" } });
  return row!.phone;
}

/** "Show" on a lead's masked number (AC-T23): `lead.view` in the lead's city. */
export async function revealLeadPhone(actor: Actor, leadId: string): Promise<string> {
  await requireLeadInScope(actor, leadId);
  const db = requireDb();
  const [row] = await db.select({ phone: leads.phone }).from(leads).where(eq(leads.id, leadId)).limit(1);
  await writeAudit(db, actor, { action: "pii.reveal", targetTable: "leads", targetId: leadId, payload: { field: "phone", via: "lead" } });
  return row!.phone;
}
