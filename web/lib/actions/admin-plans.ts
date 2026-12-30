"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { savePlan } from "@/lib/services/plans";
import { sellPlan } from "@/lib/services/plan-purchases";
import { planForm, planFormToValues } from "@/lib/validation/plans";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { PLANS_TAG } from "@/lib/plans/cached";

/* Admin → Plans form (P9-T07, 06 §18.1): validate, then save through lib/services/plans (audited). */

export type SellPlanResult = { ok: true; id: string } | { ok: false; code: ErrorCode | "generic" };

/** Sell a plan by phone (P9-T08, 06 §18.2): the customer paid staff by UPI or cash. */
export const sellPlanAction = adminAction("plan.sell", async (actor, customerId: unknown, form: unknown): Promise<SellPlanResult> => {
  try {
    const sold = await sellPlan(actor, typeof customerId === "string" ? customerId : "", form);
    refresh();
    return { ok: true, id: sold.id };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] sell plan failed", error);
    return { ok: false, code: "generic" };
  }
});

export type SavePlanResult = { ok: true; id: string } | { ok: false; code: ErrorCode; fields?: string[] };

export const savePlanAction = adminAction("plan.manage", async (actor, id: unknown, form: unknown): Promise<SavePlanResult> => {
  const parsed = planForm.safeParse(form);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    return { ok: false, code: "VALIDATION", fields };
  }
  try {
    const saved = await savePlan(actor, typeof id === "string" && id ? id : null, planFormToValues(parsed.data));
    // The customers' and the public plan lists (P9-T08) show the change at once.
    expireTags(PLANS_TAG);
    refresh();
    return { ok: true, id: saved.id };
  } catch (error) {
    if (isAppError(error)) {
      const field = error.code === "VALIDATION" ? "categoryId" : error.code === "PLAN_MARGIN" ? "payRupees" : undefined;
      return { ok: false, code: error.code, fields: field ? [field] : undefined };
    }
    console.error("[admin] save plan failed", error);
    return { ok: false, code: "VALIDATION" };
  }
});
