import { describe, expect, it } from "vitest";
import { customerPlanView, daysUpTo, planEndsOn, planReceiptNo, planUseProblem, planVisitReturns, visitsLeft } from "./purchase";

// P9-T08 (06 §18.2): a bought plan's last day, receipt number and state.

describe("planEndsOn", () => {
  it("the same day months later, across years and short months", () => {
    expect(planEndsOn("2026-12-24", 12)).toBe("2027-12-24");
    expect(planEndsOn("2026-11-30", 3)).toBe("2027-02-28");
    expect(planEndsOn("2027-08-31", 6)).toBe("2028-02-29");
    expect(planEndsOn("2026-01-31", 24)).toBe("2028-01-31");
    expect(planEndsOn("2026-03-31", 3)).toBe("2026-06-30");
  });
});

describe("receipt and state", () => {
  it("receipt number from the id", () => {
    expect(planReceiptNo("0190a0b0-0000-7000-8000-00000abc12ef")).toBe("GCP-0ABC12EF");
  });

  it("pending, active, ended (by date or expired), cancelled; visits left", () => {
    expect(customerPlanView({ status: "pending", endsOn: null }, "2026-12-24")).toBe("pending");
    expect(customerPlanView({ status: "cancelled", endsOn: "2027-12-24" }, "2026-12-24")).toBe("cancelled");
    expect(customerPlanView({ status: "cancelled", endsOn: null, paidAt: new Date() }, "2026-12-24")).toBe("refund_due");
    expect(customerPlanView({ status: "active", endsOn: "2026-12-24" }, "2026-12-24")).toBe("active");
    expect(customerPlanView({ status: "active", endsOn: "2026-12-23" }, "2026-12-24")).toBe("ended");
    expect(customerPlanView({ status: "active", endsOn: null }, "2026-12-24")).toBe("active");
    expect(customerPlanView({ status: "expired", endsOn: "2027-01-01" }, "2026-12-24")).toBe("ended");
    expect(visitsLeft({ visits: 2, visitsUsed: 1 })).toBe(1);
    expect(visitsLeft({ visits: 2, visitsUsed: 3 })).toBe(0);
  });
});

describe("plan visits", () => {
  const cp = { status: "active" as const, endsOn: "2027-12-24", visits: 2, visitsUsed: 1 };
  const today = "2026-12-25";

  it("usable while active, not ended, with a visit left and a day on or before the last day", () => {
    expect(planUseProblem(cp, { today })).toBeNull();
    expect(planUseProblem(cp, { today, day: "2027-12-24" })).toBeNull();
    expect(planUseProblem(cp, { today, day: "2027-12-25" })).toBe("PLAN_AFTER_END");
    expect(planUseProblem({ ...cp, visitsUsed: 2 }, { today })).toBe("PLAN_NO_VISITS");
    expect(planUseProblem({ ...cp, status: "pending", endsOn: null }, { today })).toBe("PLAN_NOT_USABLE");
    expect(planUseProblem({ ...cp, status: "cancelled" }, { today })).toBe("PLAN_NOT_USABLE");
    expect(planUseProblem({ ...cp, endsOn: "2026-12-24" }, { today })).toBe("PLAN_NOT_USABLE");
    expect(planUseProblem({ ...cp, status: "active", endsOn: null }, { today })).toBe("PLAN_NOT_USABLE");
  });

  it("a cancelled plan visit is given back until the start OTP", () => {
    expect(planVisitReturns({ customerPlanId: "cp1", startedAt: null })).toBe(true);
    expect(planVisitReturns({ customerPlanId: "cp1", startedAt: new Date() })).toBe(false);
    expect(planVisitReturns({ customerPlanId: null, startedAt: null })).toBe(false);
  });

  it("the days a plan visit can be on: up to the last day", () => {
    const days = [{ date: "2027-12-23" }, { date: "2027-12-24" }, { date: "2027-12-25" }];
    expect(daysUpTo(days, "2027-12-24").map((d) => d.date)).toEqual(["2027-12-23", "2027-12-24"]);
    expect(daysUpTo(days, null)).toEqual(days);
  });
});
