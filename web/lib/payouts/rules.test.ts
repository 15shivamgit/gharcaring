import { describe, expect, it } from "vitest";
import { PAYOUT_REFERENCE, cutoffOf, defaultUntil, parsePayoutTab, parseUntil, payoutCutoffOf, payoutInput, payoutNote, rupeesInput } from "./rules";

// P7-T06 (09 §6.5): the payout run's cut-off, tabs, reference and amount rules.

const ist = (local: string) => new Date(`${local}+05:30`);

describe("payout cut-off", () => {
  it("defaults to last Sunday in India time; a Sunday means the one before", () => {
    expect(defaultUntil(ist("2026-12-11T12:00:00"))).toBe("2026-12-06"); // Friday
    expect(defaultUntil(ist("2026-12-14T00:10:00"))).toBe("2026-12-13"); // Monday just after midnight IST
    expect(defaultUntil(ist("2026-12-13T23:50:00"))).toBe("2026-12-06"); // Sunday isn't over yet
    expect(defaultUntil(new Date("2026-12-13T19:00:00Z"))).toBe("2026-12-13"); // 00:30 Monday in IST
  });

  it("takes a valid date up to today, else the default", () => {
    const now = ist("2026-12-11T12:00:00");
    expect(parseUntil("2026-12-09", now)).toBe("2026-12-09");
    expect(parseUntil("2026-12-11", now)).toBe("2026-12-11");
    expect(parseUntil("2026-12-12", now)).toBe("2026-12-06");
    expect(parseUntil("2026-02-30", now)).toBe("2026-12-06");
    expect(parseUntil("yesterday", now)).toBe("2026-12-06");
    expect(parseUntil(["2026-12-09"], now)).toBe("2026-12-06");
    expect(parseUntil(undefined, now)).toBe("2026-12-06");
  });

  it("ends at midnight India time after the cut-off day", () => {
    expect(cutoffOf("2026-12-06").toISOString()).toBe("2026-12-06T18:30:00.000Z");
    expect(cutoffOf("2026-12-31").toISOString()).toBe("2026-12-31T18:30:00.000Z");
  });
});

describe("payout note", () => {
  it("writes the cut-off and reads it back; other notes have none", () => {
    expect(payoutNote("2026-12-06")).toBe("up to 2026-12-06");
    expect(payoutCutoffOf(payoutNote("2026-12-06"))).toBe("2026-12-06");
    for (const note of [null, "", "20%", "up to 2026-02-30", "up to 2026-12-06 extra", "goodwill"]) expect(payoutCutoffOf(note)).toBeNull();
  });
});

describe("payout tabs", () => {
  it("knows pay, collect and all; anything else is pay", () => {
    expect(parsePayoutTab("collect")).toBe("collect");
    expect(parsePayoutTab("all")).toBe("all");
    expect(parsePayoutTab("pay")).toBe("pay");
    expect(parsePayoutTab("other")).toBe("pay");
    expect(parsePayoutTab(undefined)).toBe("pay");
  });
});

describe("payout input", () => {
  const ok = { mechanicId: "6f1c1c1e-7a4b-4c55-9a3e-1b2c3d4e5f60", until: "2026-12-06", amountPaise: 150000, reference: " UTR-4411_ab " };

  it("accepts a UTR-like reference and trims it", () => {
    expect(payoutInput.parse(ok).reference).toBe("UTR-4411_ab");
    expect(PAYOUT_REFERENCE.test("abcd")).toBe(true);
    expect(PAYOUT_REFERENCE.test("a".repeat(40))).toBe(true);
  });

  it("refuses bad references, amounts, dates and ids", () => {
    for (const reference of ["abc", "a".repeat(41), "UTR 1234", "UTR/1234", ""]) expect(payoutInput.safeParse({ ...ok, reference }).success).toBe(false);
    for (const amountPaise of [0, -100, 1.5, 100_000_001]) expect(payoutInput.safeParse({ ...ok, amountPaise }).success).toBe(false);
    expect(payoutInput.safeParse({ ...ok, until: "2026-13-01" }).success).toBe(false);
    expect(payoutInput.safeParse({ ...ok, mechanicId: "nope" }).success).toBe(false);
  });
});

describe("rupees typed by staff", () => {
  it("reads rupees with commas, spaces, ₹ and up to two decimals", () => {
    expect(rupeesInput("1200")).toBe(120000);
    expect(rupeesInput("1,200.50")).toBe(120050);
    expect(rupeesInput("₹ 599.5")).toBe(59950);
    expect(rupeesInput("0.01")).toBe(1);
  });

  it("refuses zero, negatives, three decimals and words", () => {
    for (const text of ["0", "0.00", "-5", "1.234", "abc", "", "1e3", "."]) expect(rupeesInput(text)).toBeNull();
  });
});
