import { describe, expect, it } from "vitest";
import { customerPlanView, planEndsOn, planReceiptNo, visitsLeft } from "./purchase";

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
