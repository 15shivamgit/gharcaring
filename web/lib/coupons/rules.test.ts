import { describe, expect, it } from "vitest";
import {
  billOf,
  couponProblem,
  discountFor,
  dueWith,
  isReferralCode,
  isReservedCode,
  normalizeCode,
  randomCode,
  REFERRAL_CODE_RE,
  snapshotOf,
  type CouponContext,
} from "./rules";

// P9-T01 (06 §17.1): the coupon maths and the order of the checks.

const flat = { code: "SAVE50", kind: "flat" as const, value: 5_000, maxPaise: null };
const pct = { code: "TEN", kind: "percent" as const, value: 10, maxPaise: 15_000 };

describe("codes", () => {
  it("normalise to upper case without spaces; REF / RW are kept for referrals", () => {
    expect(normalizeCode(" diwali 100 ")).toBe("DIWALI100");
    expect(isReservedCode("REFAB12")).toBe(true);
    expect(isReservedCode("RW1234")).toBe(true);
    expect(isReservedCode("DIWALI")).toBe(false);
  });

  it("referral and reward codes (P9-T02): no look-alikes, the right shape", () => {
    expect(randomCode("REF", 6, () => new Uint8Array([0, 31, 32, 8, 255, 23]))).toBe("REFA9AJ9Z");
    for (let i = 0; i < 50; i++) expect(randomCode("REF", 6)).toMatch(REFERRAL_CODE_RE);
    expect(randomCode("RW", 8)).toMatch(/^RW[A-HJ-NP-Z2-9]{8}$/);
    expect(isReferralCode("REFABC234")).toBe(true);
    expect(isReferralCode("DIWALI")).toBe(false);
    expect(REFERRAL_CODE_RE.test("REFABCDE1")).toBe(false);
  });

  it("a snapshot keeps the cap only for a percent coupon", () => {
    expect(snapshotOf({ code: "A", kind: "flat", value: 100, maxDiscountPaise: 999 })).toEqual({ code: "A", kind: "flat", value: 100, maxPaise: null });
    expect(snapshotOf({ code: "B", kind: "percent", value: 5, maxDiscountPaise: 999 })).toEqual({ code: "B", kind: "percent", value: 5, maxPaise: 999 });
  });
});

describe("discount", () => {
  it("flat: never more than the bill", () => {
    expect(discountFor(flat, 19_900)).toBe(5_000);
    expect(discountFor(flat, 3_000)).toBe(3_000);
  });

  it("percent: in whole rupees, capped, never more than the bill", () => {
    expect(discountFor(pct, 19_900)).toBe(2_000);
    expect(discountFor(pct, 19_400)).toBe(1_900);
    expect(discountFor(pct, 999_999)).toBe(15_000);
    expect(discountFor({ ...pct, value: 33, maxPaise: null }, 1_001)).toBe(300);
    expect(discountFor({ ...pct, value: 100, maxPaise: null }, 19_900)).toBe(19_900);
  });

  it("no coupon or no bill → nothing", () => {
    expect(discountFor(null, 19_900)).toBe(0);
    expect(discountFor(flat, 0)).toBe(0);
  });

  it("due = bill + carried fee − discount on the bill only", () => {
    const b = { inspectionFeePaise: 19_900, approvedEstimatePaise: 100_000, cancellationFeePaise: 4_900, coupon: pct };
    expect(billOf(b)).toBe(119_900);
    expect(dueWith(b)).toEqual({ discountPaise: 12_000, totalDuePaise: 119_900 + 4_900 - 12_000 });
    expect(dueWith({ ...b, approvedEstimatePaise: null, coupon: null })).toEqual({ discountPaise: 0, totalDuePaise: 24_800 });
  });
});

describe("couponProblem (06 §17.1 order)", () => {
  const coupon = { active: true, ownerId: null, validFrom: null, validUntil: null, categoryIds: [], firstBookingOnly: false, maxUses: null };
  const ctx: CouponContext = { customerId: "c1", categoryId: "ac", serviceKind: "repair", today: "2026-12-23", activeBookings: 0, usedByCustomer: 0, uses: 0 };

  it("a good coupon passes", () => {
    expect(couponProblem(coupon, ctx)).toBeNull();
    expect(couponProblem({ ...coupon, ownerId: "c1", validFrom: "2026-12-23", validUntil: "2026-12-23", categoryIds: ["ac"], maxUses: 1 }, ctx)).toBeNull();
  });

  it("each rule, in order", () => {
    expect(couponProblem({ ...coupon, active: false }, ctx)).toBe("COUPON_INVALID");
    expect(couponProblem({ ...coupon, ownerId: "someone" }, ctx)).toBe("COUPON_INVALID");
    expect(couponProblem({ ...coupon, validFrom: "2026-12-24" }, ctx)).toBe("COUPON_INVALID");
    expect(couponProblem({ ...coupon, validUntil: "2026-12-22" }, ctx)).toBe("COUPON_EXPIRED");
    expect(couponProblem(coupon, { ...ctx, serviceKind: "scrap" })).toBe("COUPON_SERVICE");
    expect(couponProblem({ ...coupon, categoryIds: ["fridge"] }, ctx)).toBe("COUPON_SERVICE");
    expect(couponProblem({ ...coupon, firstBookingOnly: true }, { ...ctx, activeBookings: 1 })).toBe("COUPON_FIRST_BOOKING");
    expect(couponProblem(coupon, { ...ctx, activeBookings: 1 })).toBeNull();
    expect(couponProblem(coupon, { ...ctx, usedByCustomer: 1 })).toBe("COUPON_USED");
    expect(couponProblem({ ...coupon, maxUses: 2 }, { ...ctx, uses: 2 })).toBe("COUPON_LIMIT");
    // An expired coupon says so before the service check.
    expect(couponProblem({ ...coupon, validUntil: "2026-01-01", categoryIds: ["fridge"] }, ctx)).toBe("COUPON_EXPIRED");
  });
});
