import "server-only";
import { and, desc, eq, exists, inArray, isNull, like, or, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, mechanics, profiles, serviceCategories } from "@/lib/db/schema";
import type { BookingStatus, MechanicStatus } from "@/lib/db/schema/enums";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission, seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";

/*
 * The admin command palette's search (AC-T02, 09 §5): bookings by code, customers and partners by
 * name or the last 4+ digits of their phone. Each group needs its own permission and follows the
 * staff member's cities; phone numbers are masked for the roles that see them masked (09 §2).
 */

export const SEARCH_LIMIT = 5;

export type SearchBooking = { id: string; code: string; status: BookingStatus; city: string | null; nameEn: string; nameHi: string };
export type SearchPerson = { id: string; name: string | null; phone: string };
export type SearchPartner = SearchPerson & { city: string | null; status: MechanicStatus };
export type AdminSearchResult = { bookings: SearchBooking[]; customers: SearchPerson[]; partners: SearchPartner[] };

const EMPTY: AdminSearchResult = { bookings: [], customers: [], partners: [] };

/** `%` and `_` are LIKE wildcards: searched for literally. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Name contains the text, or (4+ digits) the phone ends with them. */
function personFilter(q: string): SQL | undefined {
  const digits = q.replace(/[\s-]/g, "");
  const parts: SQL[] = [];
  if (/^\+?\d{4,}$/.test(digits)) parts.push(like(profiles.phone, `%${digits.replace(/^\+?(91)?(?=\d{10}$)/, "")}`));
  if (/\p{L}/u.test(q) && q.length >= 2) parts.push(like(profiles.fullName, `%${escapeLike(q)}%`));
  return parts.length ? or(...parts) : undefined;
}

export async function adminSearch(actor: Actor, query: string): Promise<AdminSearchResult> {
  const q = query.trim().slice(0, 60);
  if (q.length < 2) return EMPTY;
  const scope = cityScope(actor);
  const phoneOf = seesFullPhones(actor) ? (phone: string) => phone : maskPhone;
  const db = requireDb();
  const person = personFilter(q);
  const code = q.toUpperCase().replace(/[^A-Z0-9-]/g, "");

  const findBookings = async (): Promise<SearchBooking[]> => {
    if (!hasPermission(actor, "booking.view") || code.length < 3) return [];
    return db
      .select({ id: bookings.id, code: bookings.code, status: bookings.status, city: bookings.city, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(and(like(bookings.code, `%${code}%`), scope ? inArray(bookings.city, scope) : undefined))
      .orderBy(desc(bookings.id))
      .limit(SEARCH_LIMIT);
  };

  const findCustomers = async (): Promise<SearchPerson[]> => {
    if (!hasPermission(actor, "customer.view") || !person) return [];
    // City-scoped staff: only customers with a booking in their cities.
    const inScope = scope
      ? exists(db.select({ one: bookings.id }).from(bookings).where(and(eq(bookings.customerId, profiles.id), inArray(bookings.city, scope))))
      : undefined;
    const rows = await db
      .select({ id: profiles.id, name: profiles.fullName, phone: profiles.phone })
      .from(profiles)
      .where(and(eq(profiles.role, "customer"), person, inScope))
      .orderBy(desc(profiles.createdAt))
      .limit(SEARCH_LIMIT);
    return rows.map((r) => ({ ...r, phone: phoneOf(r.phone) }));
  };

  const findPartners = async (): Promise<SearchPartner[]> => {
    if (!hasPermission(actor, "partner.view") || !person) return [];
    const rows = await db
      .select({ id: profiles.id, name: profiles.fullName, phone: profiles.phone, city: mechanics.baseCity, status: mechanics.status })
      .from(mechanics)
      .innerJoin(profiles, eq(profiles.id, mechanics.id))
      .where(and(person, scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined))
      .orderBy(desc(profiles.createdAt))
      .limit(SEARCH_LIMIT);
    return rows.map((r) => ({ ...r, phone: phoneOf(r.phone) }));
  };

  const [b, c, p] = await Promise.all([findBookings(), findCustomers(), findPartners()]);
  return { bookings: b, customers: c, partners: p };
}
