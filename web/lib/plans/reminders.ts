import type { CustomerPlanStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";

/*
 * Cron plan-reminders (P9-T10, 06 §18.4): which plans expire today, get "ends soon", or get a
 * visit-due reminder. Pure, so the service and tests share it. Days are IST calendar days.
 */

/** "Ends soon" goes this many days before the last day (and visit reminders stop then). */
export const ENDING_DAYS = 15;
/** The first visit's reminder: a week after buying, if none is booked yet. */
export const FIRST_REMINDER_DAYS = 7;

type Dated = { status: CustomerPlanStatus; startsOn: string | null; endsOn: string | null };

/** Whole days from `from` to `to` ("YYYY-MM-DD"; negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Active and its last day has passed: the cron marks it expired. */
export const isPastEnd = (cp: Dated, today: string): boolean => cp.status === "active" && cp.endsOn !== null && cp.endsOn < today;

/** Active, and today is one of its last `ENDING_DAYS` + 1 days (up to and including the last). */
export const inEndingWindow = (cp: Dated, today: string): boolean =>
  cp.status === "active" && cp.endsOn !== null && cp.endsOn >= today && daysBetween(today, cp.endsOn) <= ENDING_DAYS;

/** "Ends soon" is due: in the window and not sent yet. */
export const endingDue = (cp: Dated & { endRemindedAt: Date | null }, today: string): boolean => cp.endRemindedAt === null && inEndingWindow(cp, today);

/** The day visit `k` (0-based) is reminded: spread evenly over the plan, never before a week in. */
export function visitReminderDay(cp: { startsOn: string; endsOn: string; visits: number }, k: number): string {
  const length = daysBetween(cp.startsOn, cp.endsOn);
  return addDays(cp.startsOn, Math.max(FIRST_REMINDER_DAYS, Math.floor((k * length) / cp.visits)));
}

/**
 * The visit reminder to handle today, or null: the latest visit whose reminder day has come and
 * that wasn't handled yet. `mark` is the new `visit_reminders_sent`; `send` is false when that visit
 * is already booked or used (marked without a message). None in the "ends soon" window.
 */
export function visitReminder(
  cp: Dated & { visits: number; visitsUsed: number; visitRemindersSent: number },
  today: string,
): { k: number; mark: number; send: boolean } | null {
  if (cp.status !== "active" || !cp.startsOn || !cp.endsOn || cp.endsOn < today || inEndingWindow(cp, today)) return null;
  const dated = { startsOn: cp.startsOn, endsOn: cp.endsOn, visits: cp.visits };
  let k: number | null = null;
  for (let i = 0; i < cp.visits; i++) if (visitReminderDay(dated, i) <= today) k = i;
  if (k === null || cp.visitRemindersSent > k) return null;
  return { k, mark: k + 1, send: cp.visitsUsed <= k };
}
