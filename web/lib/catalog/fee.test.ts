import { describe, expect, it } from "vitest";
import { feeLabel } from "./fee";

describe("feeLabel", () => {
  it("shows the visit fee, or Free pickup for scrap (P8-T18)", () => {
    expect(feeLabel({ kind: "repair", inspectionFeePaise: 19900 }, "en", "Free pickup")).toBe("₹199");
    expect(feeLabel({ kind: "scrap", inspectionFeePaise: 0 }, "en", "Free pickup")).toBe("Free pickup");
  });
});
