import type { AdminBookingFilters } from "@/lib/data/bookings";
import { bookingSources, bookingStatuses, type BookingSource, type BookingStatus } from "@/lib/db/schema/enums";

/*
 * The staff bookings table's URL query ↔ filters (AC-T02). The page, its chips, saved views and
 * the export all read the same keys, so a shared or saved URL means the same rows everywhere.
 */

export type QueryInput = Record<string, string | string[] | undefined>;

/** Sort orders of the staff bookings table; "newest" is the default. */
export const ADMIN_BOOKING_SORTS = ["newest", "when", "amount"] as const;
export type AdminBookingSort = (typeof ADMIN_BOOKING_SORTS)[number];

/** URL keys in the order they are written back. */
export const BOOKING_QUERY_KEYS = ["q", "status", "city", "service", "source", "from", "to", "customer", "sort", "dir"] as const;
export type BookingQueryKey = (typeof BOOKING_QUERY_KEYS)[number];
export type BookingQuery = Partial<Record<BookingQueryKey, string>>;

const one = (v: unknown) => (typeof v === "string" && v.length <= 200 ? v : undefined);

/** Only the known keys, as single strings; unknown keys and repeated values are dropped. */
export function bookingQuery(input: QueryInput | unknown): BookingQuery {
  const source = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const query: BookingQuery = {};
  for (const key of BOOKING_QUERY_KEYS) {
    const value = one(source[key])?.trim();
    if (value) query[key] = value;
  }
  return query;
}

export function bookingFilters(query: BookingQuery, page = 1): AdminBookingFilters {
  return {
    status: bookingStatuses.includes(query.status as BookingStatus) ? (query.status as BookingStatus) : undefined,
    city: query.city,
    categoryId: query.service,
    source: bookingSources.includes(query.source as BookingSource) ? (query.source as BookingSource) : undefined,
    dateFrom: query.from,
    dateTo: query.to,
    q: query.q,
    customerId: query.customer,
    sort: ADMIN_BOOKING_SORTS.includes(query.sort as AdminBookingSort) ? (query.sort as AdminBookingSort) : undefined,
    dir: query.dir === "asc" ? "asc" : query.dir === "desc" ? "desc" : undefined,
    page,
  };
}

/** `base?query` with `changes` applied (undefined removes a key); page 1 is left out. */
export function queryHref(base: string, query: BookingQuery, changes: Partial<Record<BookingQueryKey | "page", string | undefined>> = {}): string {
  const params = new URLSearchParams();
  const merged: Record<string, string | undefined> = { ...query, ...changes };
  for (const key of [...BOOKING_QUERY_KEYS, "page"]) {
    const value = merged[key];
    if (value && !(key === "page" && value === "1")) params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
