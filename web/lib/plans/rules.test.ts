import { describe, expect, it } from "vitest";
import { SEED_PLANS } from "@/db/seed/catalog";
import { PLAN_MONTHS, PLAN_PAY_MAX_PAISE, PLAN_PRICE_PAISE, PLAN_VISITS, planMarginPaise } from "./rules";

// P9-T07 (06 §18.1): what GharCare keeps, and the draft seed plans obey the admin's rules.

describe("planMarginPaise", () => {
  it("price − visits × technician pay", () => {
    expect(planMarginPaise({ pricePaise: 34_900, visits: 2, technicianPayPaise: 15_000 })).toBe(4_900);
    expect(planMarginPaise({ pricePaise: 10_000, visits: 3, technicianPayPaise: 5_000 })).toBe(-5_000);
  });

  it("the seeded draft plans are within the limits and never lose money", () => {
    for (const p of SEED_PLANS) {
      expect(planMarginPaise(p)).toBeGreaterThanOrEqual(0);
      expect(p.visits).toBeGreaterThanOrEqual(PLAN_VISITS.min);
      expect(p.visits).toBeLessThanOrEqual(PLAN_VISITS.max);
      expect(p.months).toBeGreaterThanOrEqual(PLAN_MONTHS.min);
      expect(p.months).toBeLessThanOrEqual(PLAN_MONTHS.max);
      expect(p.pricePaise).toBeGreaterThanOrEqual(PLAN_PRICE_PAISE.min);
      expect(p.technicianPayPaise).toBeLessThanOrEqual(PLAN_PAY_MAX_PAISE);
    }
  });
});
