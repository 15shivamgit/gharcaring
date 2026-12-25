import "server-only";
import { and, asc, desc, eq, gte, ne, or, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { isUuid } from "@/lib/db/ids";
import { addresses, customerPlans, plans, profiles, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { requireCustomerInScope } from "@/lib/data/admin-customers";
import type { PlanTotals } from "@/lib/plans/view";
import { todayIST } from "@/lib/utils/dates";

/* Admin → Plans reads (P9-T07, 06 §18.1): every plan with its service, in the order customers see them. */

function requirePlans(actor: Actor) {
  if (!hasPermission(actor, "plan.manage")) throw new AppError("FORBIDDEN");
}

export async function listPlansForAdmin(actor: Actor) {
  requirePlans(actor);
  return requireDb()
    .select({ plan: plans, serviceEn: serviceCategories.nameEn, serviceHi: serviceCategories.nameHi })
    .from(plans)
    .innerJoin(serviceCategories, eq(serviceCategories.id, plans.categoryId))
    .orderBy(asc(plans.sortOrder), asc(plans.nameEn));
}

export type AdminPlanRow = Awaited<ReturnType<typeof listPlansForAdmin>>[number];

/**
 * Admin → Plans totals per plan (P9-T10, 06 §18.4): sold = paid and started (active or expired),
 * active now (not past its last day), revenue = the sold ones' price, refund due = paid, not started.
 */
export async function planTotalsForAdmin(actor: Actor, today: string = todayIST()): Promise<Record<string, PlanTotals>> {
  requirePlans(actor);
  const sold = sql`${customerPlans.status} IN ('active', 'expired')`;
  const rows = await requireDb()
    .select({
      planId: customerPlans.planId,
      sold: sql<string>`SUM(${sold})`,
      active: sql<string>`SUM(${customerPlans.status} = 'active' AND ${customerPlans.endsOn} >= ${today})`,
      revenue: sql<string>`SUM(CASE WHEN ${sold} THEN ${customerPlans.pricePaise} ELSE 0 END)`,
      refundDue: sql<string>`SUM(${customerPlans.status} = 'cancelled' AND ${customerPlans.paidAt} IS NOT NULL)`,
    })
    .from(customerPlans)
    .groupBy(customerPlans.planId);
  return Object.fromEntries(
    rows.map((r) => [r.planId, { sold: Number(r.sold), active: Number(r.active), revenuePaise: Number(r.revenue), refundDue: Number(r.refundDue) }]),
  );
}

export async function getPlanForAdmin(actor: Actor, id: string) {
  requirePlans(actor);
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const [plan] = await requireDb().select().from(plans).where(eq(plans.id, id)).limit(1);
  if (!plan) throw new AppError("NOT_FOUND");
  return plan;
}

/** The repair services a plan can be for (not scrap or waste pickups). */
export async function listPlanServices(actor: Actor) {
  requirePlans(actor);
  return requireDb()
    .select({ id: serviceCategories.id, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi })
    .from(serviceCategories)
    .where(eq(serviceCategories.kind, "repair"))
    .orderBy(asc(serviceCategories.sortOrder), asc(serviceCategories.nameEn));
}

/* ——— Buying plans (P9-T08, 06 §18.2) ——— */

/** The plans customers can buy, in order, with their service's names. Public (cached in lib/plans/cached.ts). */
export async function listActivePlans() {
  return requireDb()
    .select({
      id: plans.id,
      nameEn: plans.nameEn,
      nameHi: plans.nameHi,
      summaryEn: plans.summaryEn,
      summaryHi: plans.summaryHi,
      categoryId: plans.categoryId,
      visits: plans.visits,
      months: plans.months,
      pricePaise: plans.pricePaise,
      serviceEn: serviceCategories.nameEn,
      serviceHi: serviceCategories.nameHi,
    })
    .from(plans)
    .innerJoin(serviceCategories, eq(serviceCategories.id, plans.categoryId))
    // Only while its service is on (a switched-off service can't be booked).
    .where(and(eq(plans.active, true), eq(serviceCategories.isActive, true)))
    .orderBy(asc(plans.sortOrder), asc(plans.nameEn));
}

export type ActivePlan = Awaited<ReturnType<typeof listActivePlans>>[number];

const bought = {
  plan: customerPlans,
  serviceEn: serviceCategories.nameEn,
  serviceHi: serviceCategories.nameHi,
  serviceSlug: serviceCategories.slug, // P9-T09: the receipt's "Book a visit"
  addressLabel: addresses.label,
  addressLine: addresses.line1,
  addressArea: addresses.area,
  addressCity: addresses.city,
};

function boughtQuery() {
  return requireDb()
    .select(bought)
    .from(customerPlans)
    .innerJoin(serviceCategories, eq(serviceCategories.id, customerPlans.categoryId))
    .innerJoin(addresses, eq(addresses.id, customerPlans.addressId));
}

export type BoughtPlan = Awaited<ReturnType<typeof boughtQuery>>[number];

/** An unpaid purchase stays on My plans this long ("Payment not finished"), then only its link opens it. */
export const PENDING_SHOWN_MS = 24 * 60 * 60 * 1000;

/** The customer's plans, newest first: paid ones, and purchases started in the last 24 hours. */
export async function listOwnPlans(actor: Actor, now: Date = new Date()): Promise<BoughtPlan[]> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const since = new Date(now.getTime() - PENDING_SHOWN_MS);
  return boughtQuery()
    .where(and(eq(customerPlans.customerId, actor.userId), or(ne(customerPlans.status, "pending"), gte(customerPlans.createdAt, since))))
    .orderBy(desc(customerPlans.createdAt), desc(customerPlans.id));
}

/** One of the customer's purchases (any status); someone else's answers NOT_FOUND. */
export async function getOwnPlan(actor: Actor, id: string): Promise<BoughtPlan> {
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const [row] = await boughtQuery().where(eq(customerPlans.id, id)).limit(1);
  if (!row || row.plan.customerId !== actor.userId) throw new AppError("NOT_FOUND");
  return row;
}

/** A customer's plans for staff (the customer page's Plans tab; the customer in their cities), with who sold a phone sale. */
export async function listPlansForCustomer(actor: Actor, customerId: string) {
  await requireCustomerInScope(actor, customerId);
  return requireDb()
    .select({ ...bought, soldByName: profiles.fullName })
    .from(customerPlans)
    .innerJoin(serviceCategories, eq(serviceCategories.id, customerPlans.categoryId))
    .innerJoin(addresses, eq(addresses.id, customerPlans.addressId))
    .leftJoin(profiles, eq(profiles.id, customerPlans.soldBy))
    .where(and(eq(customerPlans.customerId, customerId), ne(customerPlans.status, "pending")))
    .orderBy(desc(customerPlans.createdAt), desc(customerPlans.id));
}
