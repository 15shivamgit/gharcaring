import type { CustomerPlanStatus } from "@/lib/db/schema/enums";

/*
 * A bought plan's dates, receipt number and what the customer sees (P9-T08, 06 §18.2). Pure, so
 * pages, services and tests share it. Days are IST calendar days ("YYYY-MM-DD").
 */

/** The same day `months` later; a day the month doesn't have becomes its last day (31 Jan + 1 → 28/29 Feb). */
export function planEndsOn(startsOn: string, months: number): string {
  const [y, m, d] = startsOn.split("-").map(Number) as [number, number, number];
  const index = m - 1 + months;
  const year = y + Math.floor(index / 12);
  const month = index % 12; // 0-based
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** "GCP-" + the id's last 8 characters, upper case. */
export function planReceiptNo(id: string): string {
  return `GCP-${id.replace(/-/g, "").slice(-8).toUpperCase()}`;
}

/** `refund_due`: paid, but another plan for the service was already active at that home (06 §18.2). */
export type CustomerPlanView = "pending" | "active" | "ended" | "cancelled" | "refund_due";

/** What the customer sees: an active plan past its last day is "ended" before the cron marks it expired. */
export function customerPlanView(cp: { status: CustomerPlanStatus; endsOn: string | null; paidAt?: Date | null }, today: string): CustomerPlanView {
  if (cp.status === "cancelled") return cp.paidAt ? "refund_due" : "cancelled";
  if (cp.status === "pending") return "pending";
  if (cp.status === "expired" || (cp.endsOn !== null && cp.endsOn < today)) return "ended";
  return "active";
}

export const visitsLeft = (cp: { visits: number; visitsUsed: number }) => Math.max(0, cp.visits - cp.visitsUsed);
