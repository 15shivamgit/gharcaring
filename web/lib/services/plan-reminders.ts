import "server-only";
import { and, asc, eq, gt, gte, isNull, lt, lte, ne, sql, type SQL } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { customerPlans, plans, profiles, serviceCategories, type CustomerPlan } from "@/lib/db/schema";
import type { NotificationParams } from "@/lib/db/schema/notifications";
import type { NotificationType } from "@/lib/notifications/catalog";
import { addDays } from "@/lib/bookings/slots";
import { ENDING_DAYS, endingDue, isPastEnd, visitReminder } from "@/lib/plans/reminders";
import { visitsLeft } from "@/lib/plans/purchase";
import { planDay } from "@/lib/plans/view";
import { todayIST } from "@/lib/utils/dates";
import { queueNotifications } from "./notify";

/*
 * Cron plan-reminders (P9-T10, 06 §18.4), daily: active plans past their last day → expired
 * ("has ended" while the plan is on sale); "ends soon" 15 days before; the latest due visit reminded
 * once. Each plan in its own transaction — the customer's profile locked first, then the plan, as a
 * sale or a booking does — with its condition read again, so two runs at once send one message.
 * (A staff cancel of a plan visit takes the plan before the profile; a deadlock there is retried.)
 * Plans whose visit reminder isn't due today are skipped without a transaction.
 */

const PAGE = 200;
export const PLAN_REMINDERS_BUDGET_MS = 60_000;

type Options = { now?: Date; budgetMs?: number; clock?: () => number };
type Candidate = CustomerPlan;
type Locked = { cp: CustomerPlan; reachable: boolean };

export async function runPlanReminders({ now = new Date(), budgetMs = PLAN_REMINDERS_BUDGET_MS, clock = Date.now }: Options = {}): Promise<{ expired: number; ending: number; due: number }> {
  const today = todayIST(now);
  const stopAt = clock() + budgetMs;
  const sweep = (where: SQL, handle: (tx: Tx, locked: Locked) => Promise<boolean>, worth: (cp: CustomerPlan) => boolean = () => true) =>
    sweepPlans(where, handle, worth, () => clock() >= stopAt);
  const lastWindowDay = addDays(today, ENDING_DAYS);
  const active = eq(customerPlans.status, "active");

  const expired = await sweep(and(active, lt(customerPlans.endsOn, today))!, async (tx, { cp, reachable }) => {
    if (!isPastEnd(cp, today)) return false;
    await tx.update(customerPlans).set({ status: "expired" }).where(eq(customerPlans.id, cp.id));
    // The message asks them to buy it again: only while that plan is on sale, and not when they already have.
    if (reachable && !(await renewed(tx, cp, today)) && (await onSale(tx, cp.planId))) await tell(tx, cp, "plan_ended", now);
    return true;
  });

  const ending = await sweep(and(active, gte(customerPlans.endsOn, today), lte(customerPlans.endsOn, lastWindowDay), isNull(customerPlans.endRemindedAt))!, async (tx, { cp, reachable }) => {
    if (!reachable || !endingDue(cp, today)) return false;
    await tx.update(customerPlans).set({ endRemindedAt: now }).where(eq(customerPlans.id, cp.id));
    await tell(tx, cp, "plan_ending", now);
    return true;
  });

  const due = await sweep(
    and(active, gt(customerPlans.endsOn, lastWindowDay), lt(customerPlans.visitsUsed, customerPlans.visits), lt(customerPlans.visitRemindersSent, customerPlans.visits))!,
    async (tx, { cp, reachable }) => {
      const reminder = visitReminder(cp, today);
      // A reminder for a customer who can't be told waits (not marked); a visit already booked is just marked.
      if (!reminder || (reminder.send && !reachable)) return false;
      await tx.update(customerPlans).set({ visitRemindersSent: reminder.mark }).where(eq(customerPlans.id, cp.id));
      if (reminder.send) await tell(tx, cp, "plan_visit_due", now);
      return reminder.send;
    },
    (cp) => visitReminder(cp, today) !== null,
  );

  return { expired, ending, due };
}

/**
 * Plans matching `where`, by id in pages, each one `worth` handling (read unlocked, checked again
 * under the lock) handled in its own retried transaction; stops when `over()`.
 */
async function sweepPlans(where: SQL, handle: (tx: Tx, locked: Locked) => Promise<boolean>, worth: (cp: CustomerPlan) => boolean, over: () => boolean): Promise<number> {
  const db = requireDb();
  let after: string | null = null;
  let count = 0;
  for (;;) {
    if (over()) return count;
    const rows: Candidate[] = await db
      .select()
      .from(customerPlans)
      .where(after ? and(where, gt(customerPlans.id, after)) : where)
      .orderBy(asc(customerPlans.id))
      .limit(PAGE);
    for (const row of rows) {
      after = row.id;
      if (!worth(row)) continue;
      if (over()) return count;
      const done = await withTxRetry(() =>
        db.transaction(async (tx) => {
          const locked = await lock(tx, row);
          return locked ? handle(tx, locked) : false;
        }),
      );
      if (done) count++;
    }
    if (rows.length < PAGE) return count;
  }
}

/** The customer's profile, then the plan, locked; reachable = not deleted or blocked. */
async function lock(tx: Tx, row: Candidate): Promise<Locked | null> {
  const [who] = await tx.select({ deletedAt: profiles.deletedAt, isBlocked: profiles.isBlocked }).from(profiles).where(eq(profiles.id, row.customerId)).for("update");
  const [cp] = await tx.select().from(customerPlans).where(eq(customerPlans.id, row.id)).for("update");
  if (!cp) return null;
  return { cp, reachable: Boolean(who && !who.deletedAt && !who.isBlocked) };
}

/** The customer already has this service's plan again for that home (bought once the old one ended). */
async function renewed(tx: Tx, cp: CustomerPlan, today: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: customerPlans.id })
    .from(customerPlans)
    .where(and(eq(customerPlans.addressId, cp.addressId), eq(customerPlans.categoryId, cp.categoryId), eq(customerPlans.status, "active"), gte(customerPlans.endsOn, today), ne(customerPlans.id, cp.id)))
    .limit(1);
  return Boolean(row);
}

/** The plan is on and so is its service (customers can buy it). */
async function onSale(tx: Tx, planId: string): Promise<boolean> {
  const [row] = await tx
    .select({ one: sql<number>`1` })
    .from(plans)
    .innerJoin(serviceCategories, eq(serviceCategories.id, plans.categoryId))
    .where(and(eq(plans.id, planId), eq(plans.active, true), eq(serviceCategories.isActive, true)))
    .limit(1);
  return Boolean(row);
}

async function tell(tx: Tx, cp: CustomerPlan, type: NotificationType, now: Date): Promise<void> {
  const [service] = await tx.select({ en: serviceCategories.nameEn, hi: serviceCategories.nameHi }).from(serviceCategories).where(eq(serviceCategories.id, cp.categoryId));
  const params: NotificationParams = {
    customerPlanId: cp.id,
    plan_en: cp.nameEn,
    plan_hi: cp.nameHi,
    service_en: service?.en ?? cp.nameEn,
    service_hi: service?.hi ?? cp.nameHi,
    left: visitsLeft(cp),
    visits: cp.visits,
    ...(cp.endsOn ? { ends_en: planDay(cp.endsOn, "en"), ends_hi: planDay(cp.endsOn, "hi") } : {}),
  };
  await queueNotifications(tx, [{ userId: cp.customerId, type, params }], now);
}
