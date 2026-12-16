import { complaintCategories, complaintStatuses } from "@/lib/db/schema/enums";
import type { AdminComplaintFilters } from "@/lib/data/complaints";
import type { UrlQuery } from "./lead-filters";

/*
 * The staff Complaints queue's URL query ↔ filters (P8-T03, 06 §15). No status = "Active" (open or
 * in progress); `status=all` shows every complaint.
 */

export const COMPLAINT_QUERY_KEYS = ["status", "category", "mine", "customer", "mechanic"] as const;
export type ComplaintQueryKey = (typeof COMPLAINT_QUERY_KEYS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const oneOf = <T extends string>(values: readonly T[], value: string | undefined): T | undefined => (values.includes(value as T) ? (value as T) : undefined);

export function complaintFilters(query: UrlQuery<ComplaintQueryKey>, page = 1): AdminComplaintFilters {
  return {
    status: query.status === "all" ? undefined : (oneOf(complaintStatuses, query.status) ?? "active"),
    category: oneOf(complaintCategories, query.category),
    mine: query.mine === "1" ? true : undefined,
    customerId: query.customer && UUID.test(query.customer) ? query.customer : undefined,
    mechanicId: query.mechanic && UUID.test(query.mechanic) ? query.mechanic : undefined,
    page,
  };
}
