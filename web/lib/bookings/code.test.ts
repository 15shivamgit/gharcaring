import { describe, expect, it } from "vitest";
import { BOOKING_CODE, formatBookingCode, istYymm } from "./code";

describe("booking code", () => {
  it("formats GC + YYMM + 5-digit sequence", () => {
    expect(formatBookingCode("2612", 42)).toBe("GC2612-00042");
    expect(formatBookingCode("2701", 99_999)).toBe("GC2701-99999");
    expect(BOOKING_CODE.test("GC2612-00042")).toBe(true);
  });

  it("rejects impossible parts", () => {
    expect(() => formatBookingCode("2612", 0)).toThrow();
    expect(() => formatBookingCode("2612", 100_000)).toThrow();
    expect(() => formatBookingCode("26-12", 1)).toThrow();
  });

  it("uses the India month, not UTC", () => {
    // 31 Dec 2026 19:00 UTC = 1 Jan 2027 00:30 IST
    expect(istYymm(new Date("2026-12-31T19:00:00Z"))).toBe("2701");
    expect(istYymm(new Date("2026-12-31T18:00:00Z"))).toBe("2612"); // 23:30 IST
  });
});
