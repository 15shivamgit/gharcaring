import { describe, expect, it } from "vitest";
import { NO_SALES, addTotals, addressLine, planDay, planName } from "./view";

// P9-T08: plan display helpers.

describe("plan view helpers", () => {
  it("name by locale, the filled address parts, a day with its year", () => {
    expect(planName({ nameEn: "AC Care", nameHi: "एसी केयर" }, "hi")).toBe("एसी केयर");
    expect(planName({ nameEn: "AC Care", nameHi: "एसी केयर" }, "en")).toBe("AC Care");
    expect(addressLine({ line: "Ward 7", area: null, city: "Begusarai" })).toBe("Ward 7, Begusarai");
    expect(planDay("2027-12-24", "en")).toBe("24 Dec 2027");
    expect(planDay("2027-01-01", "en")).toBe("1 Jan 2027");
  });

  it("P9-T10: Admin → Plans totals add up; none → zeros", () => {
    expect(addTotals([])).toEqual(NO_SALES);
    expect(
      addTotals([
        { sold: 3, active: 2, revenuePaise: 104_700, refundDue: 1 },
        { sold: 1, active: 0, revenuePaise: 34_900, refundDue: 0 },
      ]),
    ).toEqual({ sold: 4, active: 2, revenuePaise: 139_600, refundDue: 1 });
  });
});
