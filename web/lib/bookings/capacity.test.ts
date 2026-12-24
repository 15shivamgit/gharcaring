import { describe, expect, it } from "vitest";
import { capacityKey, fullSlots, roomIn, type CapacityPool } from "./capacity";
import { markFull, type DayOption } from "@/lib/booking/days";

// P9-T04 (06 §3.2): free technicians minus waiting bookings, per date + slot.

// 2026-12-27 is a Sunday (weekday 0), 2026-12-28 a Monday.
const SUN = "2026-12-27";
const MON = "2026-12-28";

const pool = (over: Partial<CapacityPool> = {}): CapacityPool => ({
  techs: [
    { id: "a", off: new Set(["0:09_12"]) },
    { id: "b", off: new Set() },
  ],
  busy: new Set(),
  waiting: new Map(),
  ...over,
});

describe("roomIn", () => {
  it("counts technicians who work the slot and have no job then, minus the waiting bookings", () => {
    expect(roomIn(pool(), MON, "09_12")).toBe(2);
    expect(roomIn(pool(), SUN, "09_12")).toBe(1); // a is off on Sunday mornings
    expect(roomIn(pool({ busy: new Set([`b|${capacityKey(SUN, "09_12")}`]) }), SUN, "09_12")).toBe(0);
    expect(roomIn(pool({ waiting: new Map([[capacityKey(MON, "12_15"), 3]]) }), MON, "12_15")).toBe(-1);
    expect(roomIn(pool({ techs: [] }), MON, "09_12")).toBe(0);
  });
});

describe("fullSlots", () => {
  it("lists the date + slots with no room", () => {
    const p = pool({ busy: new Set([`b|${capacityKey(SUN, "09_12")}`]), waiting: new Map([[capacityKey(MON, "12_15"), 2]]) });
    expect(fullSlots(p, [SUN, MON], ["09_12", "12_15"])).toEqual([capacityKey(SUN, "09_12"), capacityKey(MON, "12_15")]);
    expect(fullSlots(pool(), [SUN, MON], ["09_12", "12_15"])).toEqual([]);
  });
});

describe("markFull", () => {
  const days: (DayOption & { label: string })[] = [
    { date: SUN, label: "Sun", slots: [{ slot: "09_12", available: true }, { slot: "12_15", available: false }] },
    { date: MON, label: "Mon", slots: [{ slot: "09_12", available: true }] },
  ];

  it("marks open slots in the list Full and not available; leaves unavailable and other slots alone", () => {
    expect(markFull(days, [capacityKey(SUN, "09_12"), capacityKey(SUN, "12_15")])).toEqual([
      { date: SUN, label: "Sun", slots: [{ slot: "09_12", available: false, full: true }, { slot: "12_15", available: false }] },
      days[1],
    ]);
  });

  it("returns the days unchanged without a list", () => {
    expect(markFull(days, undefined)).toEqual(days);
    expect(markFull(days, [])).toEqual(days);
  });
});
