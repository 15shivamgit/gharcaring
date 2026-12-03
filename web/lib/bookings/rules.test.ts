import { describe, expect, it } from "vitest";
import { addDays, isValidDate, slotProblem, startOfDayIST } from "./slots";
import { canCancel, canReschedule, canTransition, cancellationFeeFor } from "./state";

const enabled = ["09_12", "12_15", "15_18"] as const;
// 10 Dec 2026, 13:10 IST
const now = new Date("2026-12-10T07:40:00Z");

describe("slots (06 §3)", () => {
  it("date helpers", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2026-12-10")).toBe(true);
    expect(startOfDayIST(now).toISOString()).toBe("2026-12-09T18:30:00.000Z");
  });

  it("same day: only slots ending ≥ 2 h from now", () => {
    expect(slotProblem("2026-12-10", "09_12", { now, enabled })).toBe("tooSoon");
    expect(slotProblem("2026-12-10", "12_15", { now, enabled })).toBe("tooSoon"); // ends 15:00, 1 h 50 m away
    expect(slotProblem("2026-12-10", "15_18", { now, enabled })).toBeNull();
  });

  it("today to +14 days only", () => {
    expect(slotProblem("2026-12-09", "15_18", { now, enabled })).toBe("past");
    expect(slotProblem("2026-12-24", "09_12", { now, enabled })).toBeNull();
    expect(slotProblem("2026-12-25", "09_12", { now, enabled })).toBe("tooFar");
  });

  it("only enabled slots; real dates", () => {
    expect(slotProblem("2026-12-11", "18_20", { now, enabled })).toBe("disabled");
    expect(slotProblem("2026-12-11", "18_20", { now, enabled: [...enabled, "18_20"] })).toBeNull();
    expect(slotProblem("2026-13-01", "09_12", { now, enabled })).toBe("invalidDate");
  });

  it("uses the India day around midnight", () => {
    // 10 Dec 23:30 IST: "today" is still the 10th, tomorrow's first slot is fine.
    const late = new Date("2026-12-10T18:00:00Z");
    expect(slotProblem("2026-12-11", "09_12", { now: late, enabled })).toBeNull();
    expect(slotProblem("2026-12-10", "15_18", { now: late, enabled })).toBe("tooSoon");
  });
});

describe("state machine (06 §2, §7)", () => {
  it("allows only listed transitions", () => {
    expect(canTransition("pending", "assigned")).toBe(true);
    expect(canTransition("pending", "completed")).toBe(false);
    expect(canTransition("cancelled", "pending")).toBe(false);
  });

  it("cancellation rights and fee", () => {
    expect(canCancel("assigned", "customer")).toBe(true);
    expect(canCancel("inspecting", "customer")).toBe(false);
    expect(canCancel("in_repair", "admin")).toBe(true);
    expect(canCancel("completed", "admin")).toBe(false);
    expect(canCancel("pending", "mechanic")).toBe(false);
    expect(cancellationFeeFor("assigned", "customer", 4900)).toBe(0);
    expect(cancellationFeeFor("on_the_way", "customer", 4900)).toBe(4900);
    expect(cancellationFeeFor("arrived", "admin", 4900)).toBe(0);
  });

  it("reschedule only before the journey", () => {
    expect(canReschedule("pending")).toBe(true);
    expect(canReschedule("assigned")).toBe(true);
    expect(canReschedule("on_the_way")).toBe(false);
  });
});
