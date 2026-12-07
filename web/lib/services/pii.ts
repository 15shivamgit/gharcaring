import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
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
