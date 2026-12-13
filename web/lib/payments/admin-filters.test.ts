import { describe, expect, it } from "vitest";
import { classifySearch, inr, monthRange, parseMonth, parsePaymentFilters, parsePaymentTab, paymentsQuery, rangeOf } from "./admin-filters";

// AC-T15 (09 §6.5): the /admin/payments query — search kinds, IST dates and months.

const NOW = new Date("2026-12-13T10:00:00Z"); // 13 Dec, 15:30 IST

describe("parsePaymentTab", () => {
  it("knows the three tabs, else Payments", () => {
    expect(parsePaymentTab("follow_up")).toBe("follow_up");
    expect(parsePaymentTab("invoices")).toBe("invoices");
    expect(parsePaymentTab("x")).toBe("payments");
    expect(parsePaymentTab(undefined)).toBe("payments");
  });
});

describe("classifySearch", () => {
  it("Razorpay ids keep their case", () => {
    expect(classifySearch(" pay_Abc123 ")).toEqual({ kind: "payment_id", value: "pay_Abc123" });
    expect(classifySearch("order_Xy9")).toEqual({ kind: "order_id", value: "order_Xy9" });
    expect(classifySearch("rfnd_Q1")).toEqual({ kind: "refund_id", value: "rfnd_Q1" });
  });

  it("invoice numbers and booking codes in any case; a part of a code", () => {
    expect(classifySearch("gc/inv/2026-27/00001")).toEqual({ kind: "invoice", value: "GC/INV/2026-27/00001" });
    expect(classifySearch("gc2612-00042")).toEqual({ kind: "code", value: "GC2612-00042" });
    expect(classifySearch("00042")).toEqual({ kind: "code_part", value: "00042" });
  });

  it("empty or anything else is no search", () => {
    expect(classifySearch("  ")).toBeNull();
    expect(classifySearch("pay_ x%")).toBeNull();
  });
});

describe("parsePaymentFilters", () => {
  it("defaults: the last 30 days up to today, no search, all methods and states", () => {
    expect(parsePaymentFilters({}, NOW)).toEqual({ q: "", search: null, method: null, status: null, from: "2026-11-14", to: "2026-12-13" });
  });

  it("reads a search, method, status and dates", () => {
    expect(parsePaymentFilters({ q: " pay_A1 ", method: "razorpay", status: "failed", from: "2026-12-01", to: "2026-12-05" }, NOW)).toEqual({
      q: "pay_A1",
      search: { kind: "payment_id", value: "pay_A1" },
      method: "razorpay",
      status: "failed",
      from: "2026-12-01",
      to: "2026-12-05",
    });
  });

  it("refuses bad values: future or broken dates, unknown method / status; from after to; over a year is cut", () => {
    const f = parsePaymentFilters({ method: "cheque", status: "lost", from: "2026-13-01", to: "2027-01-01" }, NOW);
    expect(f).toMatchObject({ method: null, status: null, from: "2026-11-14", to: "2026-12-13" });
    expect(parsePaymentFilters({ from: "2026-12-10", to: "2026-12-01" }, NOW)).toMatchObject({ from: "2026-12-01", to: "2026-12-01" });
    expect(parsePaymentFilters({ from: "2024-01-01", to: "2026-12-13" }, NOW)).toMatchObject({ from: "2025-12-13", to: "2026-12-13" });
    expect(parsePaymentFilters({ q: ["a"] }, NOW).q).toBe("");
  });
});

describe("ranges", () => {
  it("an IST date range is midnight IST to the midnight after the last day", () => {
    expect(rangeOf("2026-12-01", "2026-12-01")).toEqual({ start: new Date("2026-11-30T18:30:00Z"), end: new Date("2026-12-01T18:30:00Z") });
  });

  it("months: a valid past or current month, else this month; December runs into January", () => {
    expect(parseMonth("2026-11", NOW)).toBe("2026-11");
    expect(parseMonth("2027-01", NOW)).toBe("2026-12");
    expect(parseMonth("2026-13", NOW)).toBe("2026-12");
    expect(parseMonth(undefined, NOW)).toBe("2026-12");
    expect(monthRange("2026-12")).toEqual({ start: new Date("2026-11-30T18:30:00Z"), end: new Date("2026-12-31T18:30:00Z") });
    expect(monthRange("2026-03")).toEqual({ start: new Date("2026-02-28T18:30:00Z"), end: new Date("2026-03-31T18:30:00Z") });
  });
});

describe("paymentsQuery and inr", () => {
  it("only what is set, dates always", () => {
    expect(paymentsQuery({ q: "", method: null, status: null, from: "2026-12-01", to: "2026-12-13" })).toEqual({ from: "2026-12-01", to: "2026-12-13" });
    expect(paymentsQuery({ q: "00042", method: "cash", status: "captured", from: "a", to: "b" })).toEqual({ q: "00042", method: "cash", status: "captured", from: "a", to: "b" });
  });

  it("paise as plain rupees with two decimals", () => {
    expect(inr(144_050)).toBe("1440.50");
    expect(inr(0)).toBe("0.00");
  });
});
