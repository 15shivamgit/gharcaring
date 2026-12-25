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

/* ——— Plan visits (P9-T09, 06 §18.3) ——— */

export type PlanUseProblem = "PLAN_NOT_USABLE" | "PLAN_NO_VISITS" | "PLAN_AFTER_END";

/**
 * Why this purchase can't pay for a visit on `day` (null = it can): active and not past its last
 * day (IST; no expiry cron yet), a visit left, and the visit's day on or before the last day.
 * The service and the wizard share it; the caller checks the customer, address and service.
 */
export function planUseProblem(
  cp: { status: CustomerPlanStatus; endsOn: string | null; visits: number; visitsUsed: number },
  { today, day }: { today: string; day?: string | null },
): PlanUseProblem | null {
  if (cp.status !== "active" || cp.endsOn === null || cp.endsOn < today) return "PLAN_NOT_USABLE";
  if (cp.visitsUsed >= cp.visits) return "PLAN_NO_VISITS";
  if (day && day > cp.endsOn) return "PLAN_AFTER_END";
  return null;
}

/** Cancelling gives the plan visit back while the visit hasn't started (no start OTP yet). */
export const planVisitReturns = (b: { customerPlanId: string | null; startedAt: Date | null }) => b.customerPlanId !== null && b.startedAt === null;

/** The days a plan visit can be on: up to the plan's last day (the wizard and reschedule pickers). */
export const daysUpTo = <T extends { date: string }>(days: readonly T[], endsOn: string | null): T[] => (endsOn ? days.filter((d) => d.date <= endsOn) : [...days]);
