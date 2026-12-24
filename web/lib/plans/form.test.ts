import { describe, expect, it } from "vitest";
import type { Plan } from "@/lib/db/schema/plans";
import { EMPTY_PLAN_FORM, formMarginPaise, planToForm } from "./form";

// P9-T07 (06 §18.1): the Admin → Plans form's values and its live margin.

const PLAN: Plan = {
  id: "p1",
  nameEn: "AC Care",
  nameHi: "AC केयर",
  summaryEn: "2 visits",
  summaryHi: "2 विज़िट",
  categoryId: "c1",
  visits: 2,
  months: 12,
  pricePaise: 34_950,
  technicianPayPaise: 15_000,
  active: true,
  sortOrder: 10,
  createdBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("plan form", () => {
  it("a plan as typed values (whole rupees)", () => {
    expect(planToForm(PLAN)).toEqual({
      nameEn: "AC Care",
      nameHi: "AC केयर",
      summaryEn: "2 visits",
      summaryHi: "2 विज़िट",
      categoryId: "c1",
      visits: "2",
      months: "12",
      priceRupees: "349",
      payRupees: "150",
      sortOrder: "10",
      active: true,
    });
  });

  it("the margin once price, visits and pay are numbers", () => {
    expect(formMarginPaise({ ...EMPTY_PLAN_FORM, priceRupees: " 349 ", payRupees: "150" })).toBe(4_900);
    expect(formMarginPaise({ ...EMPTY_PLAN_FORM, priceRupees: "100", visits: "3", payRupees: "50" })).toBe(-5_000);
    expect(formMarginPaise(EMPTY_PLAN_FORM)).toBeNull();
    expect(formMarginPaise({ ...EMPTY_PLAN_FORM, priceRupees: "349", payRupees: "1.5" })).toBeNull();
    expect(formMarginPaise({ ...EMPTY_PLAN_FORM, priceRupees: "349", payRupees: "0", visits: "" })).toBeNull();
  });
});
