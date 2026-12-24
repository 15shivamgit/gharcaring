import "server-only";
import { asc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { isUuid } from "@/lib/db/ids";
import { plans, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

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
