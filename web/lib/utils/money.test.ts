import { describe, expect, it } from "vitest";
import { formatINR, paiseToRupees, rupeesToPaise } from "./money";

describe("money (paise ↔ ₹)", () => {
  it("formats whole rupees without decimals", () => {
    expect(formatINR(19900)).toBe("₹199");
  });

  it("uses Indian digit grouping", () => {
    expect(formatINR(12345600)).toBe("₹1,23,456");
  });

  it("shows paise only when present", () => {
    expect(formatINR(150050)).toBe("₹1,500.50");
  });

  it("keeps Latin digits in Hindi", () => {
    expect(formatINR(19900, "hi")).toBe("₹199");
  });

  it("converts without floating point drift", () => {
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(paiseToRupees(1999)).toBe(19.99);
  });
});
