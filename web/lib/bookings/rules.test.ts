import { describe, expect, it } from "vitest";
import { addDays, isValidDate, slotProblem, startOfDayIST } from "./slots";
import { bookableDays } from "@/lib/booking/days";
import { canCancel, canReschedule, canTransition, cancellationFeeFor, feePayableOnline } from "./state";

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

  it("a late-cancel fee is paid online on the cancelled booking only while it isn't carried (P7-T08)", () => {
    const fee = { status: "cancelled" as const, cancellationFeePaise: 4900, feeCarriedTo: null };
    expect(feePayableOnline(fee, false)).toBe(true);
    expect(feePayableOnline(fee, true)).toBe(false); // the setting carries it to the next booking
    expect(feePayableOnline({ ...fee, feeCarriedTo: "b2" }, false)).toBe(false);
    expect(feePayableOnline({ ...fee, cancellationFeePaise: 0 }, false)).toBe(false);
    expect(feePayableOnline({ ...fee, status: "completed" }, false)).toBe(false);
  });

  it("reschedule only before the journey", () => {
    expect(canReschedule("pending")).toBe(true);
    expect(canReschedule("assigned")).toBe(true);
    expect(canReschedule("on_the_way")).toBe(false);
  });
});


describe("bookableDays (wizard step 3)", () => {
  it("7 days from today; past/too-soon slots unavailable; disabled slots hidden", () => {
    const days = bookableDays(enabled, now); // 10 Dec 13:10 IST
    expect(days.map((d) => d.date)).toEqual([
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
    ]);
    expect(days[0]!.slots).toEqual([
      { slot: "09_12", available: false },
      { slot: "12_15", available: false },
      { slot: "15_18", available: true },
    ]);
    expect(days[1]!.slots.every((s) => s.available)).toBe(true);
  });
});
