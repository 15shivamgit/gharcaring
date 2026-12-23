import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import type { Coupon } from "@/lib/db/schema/coupons";
import { EMPTY_COUPON_FORM, couponToForm } from "./form";
import { couponDatesText, couponValueText } from "./display";

// P9-T01: the Admin → Coupons form's values and how a coupon reads in the list.

const base: Coupon = {
  id: "c1",
  code: "SAVE50",
  kind: "flat",
  value: 5_000,
  maxDiscountPaise: null,
  categoryIds: [],
  validFrom: null,
  validUntil: null,
  maxUses: null,
  firstBookingOnly: false,
  ownerId: null,
  active: true,
  note: null,
  createdBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const t = en.admin.cpn;

describe("couponToForm", () => {
  it("flat in rupees; empty fields stay empty", () => {
    expect(couponToForm(base)).toEqual({ ...EMPTY_COUPON_FORM, code: "SAVE50", amountRupees: "50" });
  });

  it("percent with its cap, limits and note", () => {
    const c = { ...base, kind: "percent" as const, value: 10, maxDiscountPaise: 15_000, categoryIds: ["a"], validFrom: "2026-12-01", validUntil: "2026-12-31", maxUses: 100, firstBookingOnly: true, note: "Diwali", active: false };
    expect(couponToForm(c)).toEqual({
      code: "SAVE50",
      kind: "percent",
      amountRupees: "",
      percent: "10",
      maxRupees: "150",
      categoryIds: ["a"],
      validFrom: "2026-12-01",
      validUntil: "2026-12-31",
      maxUses: "100",
      firstBookingOnly: true,
      note: "Diwali",
      active: false,
    });
    expect(couponToForm({ ...c, maxDiscountPaise: null }).maxRupees).toBe("");
  });
});

describe("display", () => {
  it("the discount", () => {
    expect(couponValueText(base, "en", t)).toBe("₹50 off");
    expect(couponValueText({ ...base, kind: "percent", value: 10, maxDiscountPaise: 15_000 }, "en", t)).toBe("10% off, up to ₹150");
    expect(couponValueText({ ...base, kind: "percent", value: 10 }, "en", t)).toBe("10% off");
  });

  it("the valid days", () => {
    expect(couponDatesText(base, "en", t)).toBe(t.anyTime);
    expect(couponDatesText({ ...base, validFrom: "2026-12-01" }, "en", t)).toMatch(/^From .*1 Dec/);
    expect(couponDatesText({ ...base, validUntil: "2026-12-31" }, "en", t)).toMatch(/^Until .*31 Dec/);
    expect(couponDatesText({ ...base, validFrom: "2026-12-01", validUntil: "2026-12-31" }, "en", t)).toMatch(/1 Dec.* – .*31 Dec/);
  });
});
