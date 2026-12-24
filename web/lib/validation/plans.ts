import { z } from "zod";
import { PLAN_MONTHS, PLAN_NAME_MAX, PLAN_NAME_MIN, PLAN_PAY_MAX_PAISE, PLAN_PRICE_PAISE, PLAN_SORT_MAX, PLAN_SUMMARY_MAX, PLAN_VISITS } from "@/lib/plans/rules";

/*
 * Admin → Plans form (P9-T07, 06 §18.1). The form sends strings; this turns them into a plan row's
 * values (whole ₹ → paise). Server only (no zod in client bundles). The margin rule is the service's.
 */

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const text = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(min).max(max));
const whole = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().regex(/^\d{1,7}$/))
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

export const planForm = z.object({
  nameEn: text(PLAN_NAME_MIN, PLAN_NAME_MAX),
  nameHi: text(PLAN_NAME_MIN, PLAN_NAME_MAX),
  summaryEn: text(0, PLAN_SUMMARY_MAX).default(""),
  summaryHi: text(0, PLAN_SUMMARY_MAX).default(""),
  categoryId: uuid,
  visits: whole(PLAN_VISITS.min, PLAN_VISITS.max),
  months: whole(PLAN_MONTHS.min, PLAN_MONTHS.max),
  priceRupees: whole(PLAN_PRICE_PAISE.min / 100, PLAN_PRICE_PAISE.max / 100),
  payRupees: whole(0, PLAN_PAY_MAX_PAISE / 100),
  sortOrder: whole(0, PLAN_SORT_MAX).default(0),
  active: z.boolean().default(false),
});

export type PlanValues = {
  nameEn: string;
  nameHi: string;
  summaryEn: string;
  summaryHi: string;
  categoryId: string;
  visits: number;
  months: number;
  pricePaise: number;
  technicianPayPaise: number;
  sortOrder: number;
  active: boolean;
};

export function planFormToValues(f: z.output<typeof planForm>): PlanValues {
  return {
    nameEn: f.nameEn,
    nameHi: f.nameHi,
    summaryEn: f.summaryEn,
    summaryHi: f.summaryHi,
    categoryId: f.categoryId.toLowerCase(),
    visits: f.visits,
    months: f.months,
    pricePaise: f.priceRupees * 100,
    technicianPayPaise: f.payRupees * 100,
    sortOrder: f.sortOrder,
    active: f.active,
  };
}
