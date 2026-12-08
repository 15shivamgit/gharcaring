import { leadStatuses, leadTypes, subscriberChannels, type LeadStatus, type LeadType, type SubscriberChannel } from "@/lib/db/schema/enums";

/*
 * The staff Leads and Subscribers tables' URL query ↔ filters (AC-T23, 09 §6.7b). The pages, their
 * chips and saved views read the same keys, so a saved URL means the same rows.
 */

/** Open = still being worked on; "Needs attention" counts only these. */
export const OPEN_LEAD_STATUSES = ["new", "contacted", "follow_up"] as const satisfies readonly LeadStatus[];

export const ADMIN_LEAD_SORTS = ["newest", "follow_up"] as const;
export type AdminLeadSort = (typeof ADMIN_LEAD_SORTS)[number];

export type AdminLeadFilters = {
  /** Name, a full mobile, or its last 4+ digits. */
  q?: string;
  type?: LeadType;
  /** One status, or "open" (new, contacted, follow-up). */
  status?: LeadStatus | "open";
  /** "me", "none" (unassigned) or a staff member's id. */
  assignee?: string;
  /** Only "Needs attention": new, or the follow-up time has passed. */
  due?: boolean;
  sort?: AdminLeadSort;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

export type AdminSubscriberFilters = {
  /** Last 4+ digits of the phone, or part of the email. */
  q?: string;
  channel?: SubscriberChannel;
  status?: "subscribed" | "unsubscribed";
  page?: number;
  pageSize?: number;
};

export const LEAD_QUERY_KEYS = ["q", "type", "status", "assignee", "due", "sort", "dir"] as const;
export type LeadQueryKey = (typeof LEAD_QUERY_KEYS)[number];
export const SUBSCRIBER_QUERY_KEYS = ["q", "channel", "status"] as const;
export type SubscriberQueryKey = (typeof SUBSCRIBER_QUERY_KEYS)[number];

export type UrlQuery<K extends string> = Partial<Record<K, string>>;

/** Only `keys`, as trimmed single strings (≤ 200 characters); anything else is dropped. */
export function pickQuery<K extends string>(keys: readonly K[], input: unknown): UrlQuery<K> {
  const source = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const query: UrlQuery<K> = {};
  for (const key of keys) {
    const raw = source[key];
    const value = typeof raw === "string" && raw.length <= 200 ? raw.trim() : "";
    if (value) query[key] = value;
  }
  return query;
}

/** `base?query` with `changes` applied (undefined removes a key), keys in `keys` order; page 1 is left out. */
export function queryHref<K extends string>(keys: readonly K[], base: string, query: UrlQuery<K>, changes: Partial<Record<K | "page", string | undefined>> = {}): string {
  const params = new URLSearchParams();
  const merged: Record<string, string | undefined> = { ...query, ...changes };
  for (const key of [...keys, "page"]) {
    const value = merged[key];
    if (value && !(key === "page" && value === "1")) params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const oneOf = <T extends string>(values: readonly T[], value: string | undefined): T | undefined => (values.includes(value as T) ? (value as T) : undefined);

export function leadFilters(query: UrlQuery<LeadQueryKey>, page = 1): AdminLeadFilters {
  const assignee = query.assignee;
  return {
    q: query.q,
    type: oneOf(leadTypes, query.type),
    status: query.status === "open" ? "open" : oneOf(leadStatuses, query.status),
    assignee: assignee === "me" || assignee === "none" || (assignee && UUID.test(assignee)) ? assignee : undefined,
    due: query.due === "1" ? true : undefined,
    sort: oneOf(ADMIN_LEAD_SORTS, query.sort),
    dir: query.dir === "asc" ? "asc" : query.dir === "desc" ? "desc" : undefined,
    page,
  };
}

export function subscriberFilters(query: UrlQuery<SubscriberQueryKey>, page = 1): AdminSubscriberFilters {
  return {
    q: query.q,
    channel: oneOf(subscriberChannels, query.channel),
    status: oneOf(["subscribed", "unsubscribed"] as const, query.status),
    page,
  };
}
