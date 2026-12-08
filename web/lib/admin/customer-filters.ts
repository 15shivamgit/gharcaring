import type { AdminCustomerFilters } from "@/lib/data/admin-customers";

/*
 * The staff customers table's URL query ↔ filters (AC-T05, 09 §6.2). The page, its chips and the
 * saved views read the same keys, so a saved URL means the same rows.
 */

/** Sort orders of the staff customers table; "newest" (joined) is the default. */
export const ADMIN_CUSTOMER_SORTS = ["newest", "last_booking", "bookings", "ltv"] as const;
export type AdminCustomerSort = (typeof ADMIN_CUSTOMER_SORTS)[number];

/** URL keys in the order they are written back. */
export const CUSTOMER_QUERY_KEYS = ["q", "tag", "status", "sort", "dir"] as const;
export type CustomerQueryKey = (typeof CUSTOMER_QUERY_KEYS)[number];
export type CustomerQuery = Partial<Record<CustomerQueryKey, string>>;

/** Only the known keys, as trimmed single strings (≤ 200 characters); anything else is dropped. */
export function customerQuery(input: unknown): CustomerQuery {
  const source = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const query: CustomerQuery = {};
  for (const key of CUSTOMER_QUERY_KEYS) {
    const raw = source[key];
    const value = typeof raw === "string" && raw.length <= 200 ? raw.trim() : "";
    if (value) query[key] = value;
  }
  return query;
}

export function customerFilters(query: CustomerQuery, page = 1): AdminCustomerFilters {
  return {
    q: query.q,
    tag: query.tag,
    status: query.status === "active" || query.status === "blocked" ? query.status : undefined,
    sort: ADMIN_CUSTOMER_SORTS.includes(query.sort as AdminCustomerSort) ? (query.sort as AdminCustomerSort) : undefined,
    dir: query.dir === "asc" ? "asc" : query.dir === "desc" ? "desc" : undefined,
    page,
  };
}

/** A built-in tag's translated label; custom tags show as they are. */
export function tagLabel(tag: string, t: { tagLabels: Record<string, string> }): string {
  return Object.hasOwn(t.tagLabels, tag) ? t.tagLabels[tag]! : tag;
}

/** `base?query` with `changes` applied (undefined removes a key); page 1 is left out. */
export function customerHref(base: string, query: CustomerQuery, changes: Partial<Record<CustomerQueryKey | "page", string | undefined>> = {}): string {
  const params = new URLSearchParams();
  const merged: Record<string, string | undefined> = { ...query, ...changes };
  for (const key of [...CUSTOMER_QUERY_KEYS, "page"]) {
    const value = merged[key];
    if (value && !(key === "page" && value === "1")) params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
