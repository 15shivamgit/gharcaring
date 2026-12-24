/*
 * AMC plan rules (P9-T07, 06 §18.1, ADR-041). Pure, shared by the admin form (live margin), the
 * server's validation and the service.
 */

export const PLAN_NAME_MIN = 3;
export const PLAN_NAME_MAX = 80;
export const PLAN_SUMMARY_MAX = 300;
export const PLAN_VISITS = { min: 1, max: 12 } as const;
export const PLAN_MONTHS = { min: 3, max: 24 } as const;
/** ₹1–₹50,000. */
export const PLAN_PRICE_PAISE = { min: 100, max: 5_000_000 } as const;
/** ₹0–₹5,000 per visit. */
export const PLAN_PAY_MAX_PAISE = 500_000;
export const PLAN_SORT_MAX = 999;

export type PlanMoney = { pricePaise: number; visits: number; technicianPayPaise: number };

/** What GharCare keeps before payment fees: price − visits × technician pay (unused visits add to it). */
export function planMarginPaise(p: PlanMoney): number {
  return p.pricePaise - p.visits * p.technicianPayPaise;
}
