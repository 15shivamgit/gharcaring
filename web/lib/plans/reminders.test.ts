import { describe, expect, it } from "vitest";
import { ENDING_DAYS, FIRST_REMINDER_DAYS, daysBetween, endingDue, inEndingWindow, isPastEnd, visitReminder, visitReminderDay } from "./reminders";

// P9-T10 (06 §18.4): which plans the daily cron expires, tells "ends soon", or reminds of a visit.

const AC = { status: "active" as const, startsOn: "2027-01-01", endsOn: "2028-01-01", visits: 2, visitsUsed: 0, visitRemindersSent: 0, endRemindedAt: null };

describe("plan dates", () => {
  it("days between two IST days, either way", () => {
    expect(daysBetween("2027-01-01", "2028-01-01")).toBe(365);
    expect(daysBetween("2028-01-01", "2027-12-17")).toBe(-15);
    expect(daysBetween("2027-03-31", "2027-03-31")).toBe(0);
  });

  it("past its end: only an active plan after its last day", () => {
    expect(isPastEnd(AC, "2028-01-01")).toBe(false);
    expect(isPastEnd(AC, "2028-01-02")).toBe(true);
    expect(isPastEnd({ ...AC, status: "expired" }, "2028-02-01")).toBe(false);
    expect(isPastEnd({ ...AC, status: "pending", endsOn: null }, "2028-02-01")).toBe(false);
  });

  it("ends soon: the last 15 days up to the last day, once", () => {
    expect(ENDING_DAYS).toBe(15);
    expect(inEndingWindow(AC, "2027-12-16")).toBe(false);
    expect(inEndingWindow(AC, "2027-12-17")).toBe(true);
    expect(inEndingWindow(AC, "2028-01-01")).toBe(true);
    expect(inEndingWindow(AC, "2028-01-02")).toBe(false);
    expect(inEndingWindow({ ...AC, status: "cancelled" }, "2027-12-20")).toBe(false);
    expect(inEndingWindow({ ...AC, endsOn: null }, "2027-12-20")).toBe(false);
    expect(endingDue(AC, "2027-12-20")).toBe(true);
    expect(endingDue({ ...AC, endRemindedAt: new Date() }, "2027-12-20")).toBe(false);
  });
});

describe("visit reminders", () => {
  it("spread evenly over the plan, the first a week in", () => {
    expect(FIRST_REMINDER_DAYS).toBe(7);
    expect(visitReminderDay(AC, 0)).toBe("2027-01-08");
    expect(visitReminderDay(AC, 1)).toBe("2027-07-02"); // 182 days
    const ro = { startsOn: "2027-01-01", endsOn: "2028-01-01", visits: 4 };
    expect([0, 1, 2, 3].map((k) => visitReminderDay(ro, k))).toEqual(["2027-01-08", "2027-04-02", "2027-07-02", "2027-10-01"]);
  });

  it("the latest visit due, once; marked without a message when it is booked already", () => {
    expect(visitReminder(AC, "2027-01-07")).toBeNull(); // not yet
    expect(visitReminder(AC, "2027-01-08")).toEqual({ k: 0, mark: 1, send: true });
    expect(visitReminder({ ...AC, visitsUsed: 1 }, "2027-01-08")).toEqual({ k: 0, mark: 1, send: false });
    expect(visitReminder({ ...AC, visitRemindersSent: 1 }, "2027-03-01")).toBeNull(); // handled
    expect(visitReminder({ ...AC, visitRemindersSent: 1, visitsUsed: 1 }, "2027-07-02")).toEqual({ k: 1, mark: 2, send: true });
    expect(visitReminder({ ...AC, visitRemindersSent: 1, visitsUsed: 2 }, "2027-07-02")).toEqual({ k: 1, mark: 2, send: false });
    // Ignored the first: only the latest is sent.
    expect(visitReminder(AC, "2027-08-01")).toEqual({ k: 1, mark: 2, send: true });
    expect(visitReminder({ ...AC, visitRemindersSent: 2 }, "2027-08-01")).toBeNull();
  });

  it("none in the ends-soon window, after the end, or for a plan that isn't active and dated", () => {
    expect(visitReminder(AC, "2027-12-17")).toBeNull();
    expect(visitReminder(AC, "2028-01-05")).toBeNull();
    expect(visitReminder({ ...AC, status: "expired" }, "2027-08-01")).toBeNull();
    expect(visitReminder({ ...AC, status: "pending", startsOn: null, endsOn: null }, "2027-08-01")).toBeNull();
    expect(visitReminder({ ...AC, endsOn: null }, "2027-08-01")).toBeNull();
  });
});
