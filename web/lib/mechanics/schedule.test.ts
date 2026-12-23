import { describe, expect, it } from "vitest";
import { isOffIn, offDays, offKey, readOffSlots, WEEK_ORDER, weekdayName, weekdayOf, workingSlotCount } from "./schedule";

// P9-T03 (06 §3.1): weekly working slots.

const ENABLED = ["09_12", "12_15", "15_18"] as const;

describe("weekdays", () => {
  it("are those of the calendar date, Monday first on screen", () => {
    expect(weekdayOf("2026-12-27")).toBe(0); // Sunday
    expect(weekdayOf("2026-12-28")).toBe(1);
    expect(weekdayOf("2027-01-02")).toBe(6);
    expect(WEEK_ORDER).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(WEEK_ORDER.map((d) => weekdayName(d, "en"))).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
    expect(weekdayName(0, "hi")).toBe("रविवार");
  });

  it("isOffIn looks up the date's weekday and the slot", () => {
    const off = new Set([offKey(0, "09_12")]);
    expect(isOffIn(off, "2026-12-27", "09_12")).toBe(true);
    expect(isOffIn(off, "2026-12-27", "12_15")).toBe(false);
    expect(isOffIn(off, "2026-12-28", "09_12")).toBe(false);
  });
});

describe("readOffSlots", () => {
  it("reads weekday:slot values and drops repeats", () => {
    expect(readOffSlots(["0:09_12", "1:15_18", "0:09_12"])).toEqual([
      { weekday: 0, slot: "09_12" },
      { weekday: 1, slot: "15_18" },
    ]);
    expect(readOffSlots([])).toEqual([]);
  });

  it("refuses anything else", () => {
    for (const bad of [undefined, null, "0:09_12", [1], ["7:09_12"], ["0:10_12"], ["0"], ["x:09_12"], Array.from({ length: 29 }, () => "0:09_12")]) {
      expect(readOffSlots(bad)).toBeNull();
    }
  });
});

describe("summaries", () => {
  it("counts the enabled slots left on in the week", () => {
    expect(workingSlotCount(new Set(), ENABLED)).toBe(21);
    expect(workingSlotCount(new Set(["0:09_12", "0:12_15", "0:15_18", "1:18_20"]), ENABLED)).toBe(18);
    const all = new Set(WEEK_ORDER.flatMap((d) => ENABLED.map((s) => offKey(d, s))));
    expect(workingSlotCount(all, ENABLED)).toBe(0);
  });

  it("lists the days with something off, Monday first, ignoring slots that aren't enabled", () => {
    const off = new Set(["0:09_12", "0:12_15", "0:15_18", "1:15_18", "2:18_20"]);
    expect(offDays(off, ENABLED)).toEqual([
      { weekday: 1, slots: ["15_18"], allDay: false },
      { weekday: 0, slots: ["09_12", "12_15", "15_18"], allDay: true },
    ]);
    expect(offDays(new Set(), ENABLED)).toEqual([]);
  });
});
