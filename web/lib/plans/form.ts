import type { Plan } from "@/lib/db/schema/plans";
import { planMarginPaise } from "./rules";

/*
 * The Admin → Plans form's values (P9-T07, 06 §18.1): strings as typed, whole ₹ not paise. The
 * server turns them into a plan row (lib/validation/plans.ts). No zod here: the form is a client bundle.
 */

export type PlanFormValues = {
  nameEn: string;
  nameHi: string;
  summaryEn: string;
  summaryHi: string;
  categoryId: string;
  visits: string;
  months: string;
  priceRupees: string;
  payRupees: string;
  sortOrder: string;
  active: boolean;
};

export const EMPTY_PLAN_FORM: PlanFormValues = {
  nameEn: "",
  nameHi: "",
  summaryEn: "",
  summaryHi: "",
  categoryId: "",
  visits: "2",
  months: "12",
  priceRupees: "",
  payRupees: "",
  sortOrder: "0",
  active: false,
};

export function planToForm(p: Plan): PlanFormValues {
  return {
    nameEn: p.nameEn,
    nameHi: p.nameHi,
    summaryEn: p.summaryEn,
    summaryHi: p.summaryHi,
    categoryId: p.categoryId,
    visits: String(p.visits),
    months: String(p.months),
    priceRupees: String(Math.floor(p.pricePaise / 100)),
    payRupees: String(Math.floor(p.technicianPayPaise / 100)),
    sortOrder: String(p.sortOrder),
    active: p.active,
  };
}

const whole = (s: string) => (/^\d{1,7}$/.test(s.trim()) ? Number(s.trim()) : null);

/** The margin for what is typed so far (paise), or null while price, visits or pay isn't a number. */
export function formMarginPaise(f: PlanFormValues): number | null {
  const price = whole(f.priceRupees);
  const visits = whole(f.visits);
  const pay = whole(f.payRupees);
  if (price === null || visits === null || pay === null) return null;
  return planMarginPaise({ pricePaise: price * 100, visits, technicianPayPaise: pay * 100 });
}
