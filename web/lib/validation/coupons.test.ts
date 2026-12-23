import { describe, expect, it } from "vitest";
import { couponCodeInput, couponForm, couponFormToValues } from "./coupons";

// P9-T01 (06 §17.1): the Admin → Coupons form and the customer's code box.

const ID = "0193b3e0-0000-7000-8000-000000000001";
const ok = { code: " save 50 ", kind: "flat", amountRupees: "50", percent: "", maxRupees: "" };
const paths = (input: unknown) => {
  const r = couponForm.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("couponForm", () => {
  it("a flat coupon: rupees → paise, defaults filled in", () => {
    const parsed = couponForm.parse(ok);
    expect(couponFormToValues(parsed)).toEqual({
      code: "SAVE50",
      kind: "flat",
      value: 5_000,
      maxDiscountPaise: null,
      categoryIds: [],
      validFrom: null,
      validUntil: null,
      maxUses: null,
      firstBookingOnly: false,
      note: null,
      active: true,
    });
  });

  it("a percent coupon with cap, services, days, uses and note", () => {
    const parsed = couponForm.parse({
      ...ok,
      kind: "percent",
      percent: "10",
      maxRupees: "150",
      categoryIds: [ID.toUpperCase(), ID],
      validFrom: "2026-12-01",
      validUntil: "2026-12-31",
      maxUses: "100",
      firstBookingOnly: true,
      note: "  Diwali ",
      active: false,
    });
    expect(couponFormToValues(parsed)).toMatchObject({ kind: "percent", value: 10, maxDiscountPaise: 15_000, categoryIds: [ID], validFrom: "2026-12-01", validUntil: "2026-12-31", maxUses: 100, firstBookingOnly: true, note: "Diwali", active: false });
    expect(couponFormToValues(couponForm.parse({ ...ok, kind: "percent", percent: "5" })).maxDiscountPaise).toBeNull();
  });

  it("refuses bad fields", () => {
    expect(paths({ ...ok, code: "AB" })).toEqual(["code"]);
    expect(paths({ ...ok, code: "REF1234" })).toEqual(["code"]);
    expect(paths({ ...ok, code: "RW1234" })).toEqual(["code"]);
    expect(paths({ ...ok, amountRupees: "" })).toEqual(["amountRupees"]);
    expect(paths({ ...ok, amountRupees: "5001" })).toEqual(["amountRupees"]);
    expect(paths({ ...ok, kind: "percent", percent: "" })).toEqual(["percent"]);
    expect(paths({ ...ok, kind: "percent", percent: "101" })).toEqual(["percent"]);
    expect(paths({ ...ok, validFrom: "2026-12-31", validUntil: "2026-12-01" })).toEqual(["validUntil"]);
    expect(paths({ ...ok, maxUses: "0" })).toEqual(["maxUses"]);
    expect(paths({ ...ok, categoryIds: ["x"] })).toEqual(["categoryIds.0"]);
    expect(paths({ ...ok, note: "x".repeat(201) })).toEqual(["note"]);
  });
});

describe("couponCodeInput", () => {
  it("normalises; empty → null; long → refused", () => {
    expect(couponCodeInput.parse(" save50 ")).toBe("SAVE50");
    expect(couponCodeInput.parse("   ")).toBeNull();
    expect(couponCodeInput.parse("")).toBeNull();
    expect(couponCodeInput.parse(undefined)).toBeNull();
    expect(couponCodeInput.safeParse("x".repeat(41)).success).toBe(false);
  });
});
