import { describe, expect, it } from "vitest";
import { NOT_STARTED_AFTER_MS, REMIND_BEFORE_MS, notStartedSlot, reminderSlot } from "./reminders";

// P6-T05: which slot of today (India time) is due for a reminder, and which for a "not started" alert.

const at = (hhmm: string, date = "2026-12-10") => new Date(`${date}T${hhmm}:00+05:30`);
const slotOf = (due: { slot: string } | null) => due?.slot ?? null;

describe("reminderSlot: from 60 min before a slot starts until it starts", () => {
  it.each([
    ["07:59", null],
    ["08:00", "09_12"],
    ["08:59", "09_12"],
    ["09:00", null],
    ["10:59", null],
    ["11:00", "12_15"],
    ["14:30", "15_18"],
    ["17:00", "18_20"],
    ["18:00", null],
    ["23:30", null],
  ])("%s IST → %s", (hhmm, slot) => {
    expect(slotOf(reminderSlot(at(hhmm)))).toBe(slot);
  });

  it("names today's India date and the slot's start", () => {
    expect(reminderSlot(at("11:15"))).toEqual({ date: "2026-12-10", slot: "12_15", start: at("12:00") });
    expect(REMIND_BEFORE_MS).toBe(3_600_000);
  });
});

describe("notStartedSlot: from 30 min into a slot until it ends", () => {
  it.each([
    ["09:29", null],
    ["09:30", "09_12"],
    ["11:59", "09_12"],
    ["12:00", null],
    ["12:30", "12_15"],
    ["15:45", "15_18"],
    ["18:30", "18_20"],
    ["19:59", "18_20"],
    ["20:00", null],
    ["06:00", null],
  ])("%s IST → %s", (hhmm, slot) => {
    expect(slotOf(notStartedSlot(at(hhmm)))).toBe(slot);
  });

  it("names the slot's start", () => {
    expect(notStartedSlot(at("13:10"))).toEqual({ date: "2026-12-10", slot: "12_15", start: at("12:00") });
    expect(NOT_STARTED_AFTER_MS).toBe(1_800_000);
  });
});
