"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { saveCoupon } from "@/lib/services/coupons";
import { couponForm, couponFormToValues } from "@/lib/validation/coupons";
import { isAppError, type ErrorCode } from "@/lib/errors";

/* Admin → Coupons form (P9-T01, 06 §17.1): validate, then save through lib/services/coupons (audited). */

export type SaveCouponResult = { ok: true; id: string } | { ok: false; code: ErrorCode; fields?: string[] };

const FIELD_OF: Partial<Record<ErrorCode, string>> = { COUPON_CODE_TAKEN: "code", COUPON_CODE_LOCKED: "code" };

export const saveCouponAction = adminAction("coupon.manage", async (actor, id: unknown, form: unknown): Promise<SaveCouponResult> => {
  const parsed = couponForm.safeParse(form);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    return { ok: false, code: "VALIDATION", fields };
  }
  try {
    const saved = await saveCoupon(actor, typeof id === "string" && id ? id : null, couponFormToValues(parsed.data));
    refresh();
    return { ok: true, id: saved.id };
  } catch (error) {
    if (isAppError(error)) {
      const field = error.code === "VALIDATION" ? "categoryIds" : FIELD_OF[error.code];
      return { ok: false, code: error.code, fields: field ? [field] : undefined };
    }
    console.error("[admin] save coupon failed", error);
    return { ok: false, code: "VALIDATION" };
  }
});
