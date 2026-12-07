import "server-only";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { addresses, bookings, profiles, serviceCategories, user, type Address } from "@/lib/db/schema";
import type { BookingStatus, TimeSlot, UserRole } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/*
 * Staff lookup of a caller by phone (P2-T14, 06 §11 step 1): who they are, their saved addresses
 * and recent bookings, so an assisted booking can reuse them. Staff only.
 */

export type CallerLookup =
  | { found: false; phone: string }
  | {
      found: true;
      phone: string;
      id: string;
      fullName: string | null;
      role: UserRole | null;
      /** Technician / staff numbers (or deleted accounts) can't get a customer booking. */
      bookable: boolean;
      /** Privacy notice accepted in the app, or verbal consent recorded by staff. */
      hasConsent: boolean;
      addresses: Address[];
      bookingCount: number;
      recent: { id: string; code: string; status: BookingStatus; scheduledDate: string; timeSlot: TimeSlot; categoryEn: string; categoryHi: string }[];
    };

export async function findCallerByPhone(actor: Actor, phone: string): Promise<CallerLookup> {
  if (!hasPermission(actor, "booking.create_assisted")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [row] = await db
    .select({
      id: user.id,
      fullName: profiles.fullName,
      role: profiles.role,
      consentAt: profiles.consentAt,
      verbalConsentAt: profiles.verbalConsentAt,
      deletedAt: profiles.deletedAt,
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.id, user.id))
    .where(eq(user.phoneNumber, phone))
    .limit(1);
  if (!row) return { found: false, phone };

  const [saved, [total], recent] = await Promise.all([
    db
      .select()
      .from(addresses)
      .where(and(eq(addresses.userId, row.id), isNull(addresses.deletedAt)))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt)),
    db.select({ n: count() }).from(bookings).where(eq(bookings.customerId, row.id)),
    db
      .select({
        id: bookings.id,
        code: bookings.code,
        status: bookings.status,
        scheduledDate: bookings.scheduledDate,
        timeSlot: bookings.timeSlot,
        categoryEn: serviceCategories.nameEn,
        categoryHi: serviceCategories.nameHi,
      })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(eq(bookings.customerId, row.id))
      .orderBy(desc(bookings.id))
      .limit(5),
  ]);

  return {
    found: true,
    phone,
    id: row.id,
    fullName: row.fullName ?? null,
    role: row.role ?? null,
    bookable: !row.deletedAt && (row.role === null || row.role === "customer"),
    hasConsent: Boolean(row.consentAt || row.verbalConsentAt),
    addresses: saved,
    bookingCount: Number(total?.n ?? 0),
    recent,
  };
}
