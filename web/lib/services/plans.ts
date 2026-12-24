import "server-only";
import { and, eq } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { plans, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { planMarginPaise } from "@/lib/plans/rules";
import type { PlanValues } from "@/lib/validation/plans";
import { writeAudit } from "./audit";

/*
 * Admin → Plans (P9-T07, 06 §18.1, ADR-041): create and edit AMC plans. A plan is for one repair
 * service; its technician pay for all its visits can't be more than its price (`PLAN_MARGIN`).
 * Plans are never deleted (switch one off instead); every save is audit-logged.
 */

async function checkService(tx: Tx, categoryId: string) {
  const [row] = await tx
    .select({ id: serviceCategories.id })
    .from(serviceCategories)
    .where(and(eq(serviceCategories.id, categoryId), eq(serviceCategories.kind, "repair")))
    .limit(1);
  if (!row) throw new AppError("VALIDATION", "categoryId");
}

/** Create (`id` null) or update a plan. */
export async function savePlan(actor: Actor, id: string | null, values: PlanValues): Promise<{ id: string }> {
  if (!hasPermission(actor, "plan.manage")) throw new AppError("FORBIDDEN");
  if (planMarginPaise(values) < 0) throw new AppError("PLAN_MARGIN");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await checkService(tx, values.categoryId);
      const payload = { name: values.nameEn, pricePaise: values.pricePaise, visits: values.visits, technicianPayPaise: values.technicianPayPaise, active: values.active };
      if (!id) {
        const newId = uuidv7();
        await tx.insert(plans).values({ id: newId, ...values, createdBy: actor.userId });
        await writeAudit(tx, actor, { action: "plan.create", targetTable: "plans", targetId: newId, payload });
        return { id: newId };
      }
      const [current] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.id, id)).for("update");
      if (!current) throw new AppError("NOT_FOUND");
      await tx.update(plans).set(values).where(eq(plans.id, id));
      await writeAudit(tx, actor, { action: "plan.update", targetTable: "plans", targetId: id, payload });
      return { id };
    }),
  );
}
