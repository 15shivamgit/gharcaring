import "server-only";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { addresses, customerPlans } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { todayIST } from "@/lib/utils/dates";

/* ——— Plan visits (P9-T09, 06 §18.3) ——— */

/** A purchase that can pay for a visit now (the wizard and the phone booking offer it). */
export type UsablePlan = {
  customerPlanId: string;
  addressId: string;
  categoryId: string;
  nameEn: string;
  nameHi: string;
  visits: number;
  visitsUsed: number;
  endsOn: string;
};

const usableColumns = {
  customerPlanId: customerPlans.id,
  addressId: customerPlans.addressId,
  categoryId: customerPlans.categoryId,
  nameEn: customerPlans.nameEn,
  nameHi: customerPlans.nameHi,
  visits: customerPlans.visits,
  visitsUsed: customerPlans.visitsUsed,
  endsOn: sql<string>`${customerPlans.endsOn}`,
};

/** Active, not past its last day (IST), a visit left, at a live address (the same rule as planUseProblem). */
function usableWhere(customerId: string, now: Date) {
  return and(
    eq(customerPlans.customerId, customerId),
    eq(customerPlans.status, "active"),
    gte(customerPlans.endsOn, todayIST(now)),
    lt(customerPlans.visitsUsed, customerPlans.visits),
    isNull(addresses.deletedAt),
  );
}

/** The customer's usable plans for one service, by address id (wizard step 3). */
export async function usablePlansForService(actor: Actor, categoryId: string, now: Date = new Date()): Promise<Record<string, UsablePlan>> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select(usableColumns)
    .from(customerPlans)
    .innerJoin(addresses, eq(addresses.id, customerPlans.addressId))
    .where(and(usableWhere(actor.userId, now), eq(customerPlans.categoryId, categoryId)));
  return Object.fromEntries(rows.map((r) => [r.addressId, r]));
}

/** A caller's usable plans at the given saved addresses (the phone booking; the staff member's cities). */
export async function usablePlansAt(customerId: string, addressIds: readonly string[], now: Date = new Date()): Promise<UsablePlan[]> {
  if (addressIds.length === 0) return [];
  return requireDb()
    .select(usableColumns)
    .from(customerPlans)
    .innerJoin(addresses, eq(addresses.id, customerPlans.addressId))
    .where(and(usableWhere(customerId, now), inArray(customerPlans.addressId, [...addressIds])));
}
