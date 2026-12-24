import { describe, expect, it } from "vitest";
import { planForm, planFormToValues } from "./plans";

// P9-T07 (06 §18.1): the Admin → Plans form, strings in, a plan row's values out.

const ok = {
  nameEn: "  AC   Care ",
  nameHi: "AC केयर",
  summaryEn: "2 services",
  summaryHi: "",
  categoryId: "0190A0B0-0000-7000-8000-000000000001",
  visits: "2",
  months: "12",
  priceRupees: "349",
  payRupees: "150",
  sortOrder: "5",
  active: true,
};
const fields = (input: unknown) => {
  const r = planForm.safeParse(input);
  return r.success ? [] : [...new Set(r.error.issues.map((i) => String(i.path[0])))];
};

describe("planForm", () => {
  it("₹ → paise, tidy names, lower-case id", () => {
    expect(planFormToValues(planForm.parse(ok))).toEqual({
      nameEn: "AC Care",
      nameHi: "AC केयर",
      summaryEn: "2 services",
      summaryHi: "",
      categoryId: "0190a0b0-0000-7000-8000-000000000001",
      visits: 2,
      months: 12,
      pricePaise: 34_900,
      technicianPayPaise: 15_000,
      sortOrder: 5,
      active: true,
    });
  });

  it("defaults: no summaries, order 0, off", () => {
    const { summaryEn: _a, summaryHi: _b, sortOrder: _c, active: _d, ...bare } = ok;
    expect(planForm.parse(bare)).toMatchObject({ summaryEn: "", summaryHi: "", sortOrder: 0, active: false });
  });

  it("each limit points at its field", () => {
    expect(fields({ ...ok, nameEn: "AC", nameHi: "x".repeat(81) })).toEqual(["nameEn", "nameHi"]);
    expect(fields({ ...ok, summaryEn: "x".repeat(301) })).toEqual(["summaryEn"]);
    expect(fields({ ...ok, categoryId: "nope" })).toEqual(["categoryId"]);
    expect(fields({ ...ok, visits: "0", months: "25" })).toEqual(["visits", "months"]);
    expect(fields({ ...ok, months: "2" })).toEqual(["months"]);
    expect(fields({ ...ok, priceRupees: "0" })).toEqual(["priceRupees"]);
    expect(fields({ ...ok, priceRupees: "50001", payRupees: "5001" })).toEqual(["priceRupees", "payRupees"]);
    expect(fields({ ...ok, payRupees: "1.5", sortOrder: "1000" })).toEqual(["payRupees", "sortOrder"]);
    expect(fields({ ...ok, payRupees: "0" })).toEqual([]);
  });
});
