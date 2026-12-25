import { describe, expect, it } from "vitest";
import { formatDateIST, formatMonthIST, todayIST } from "./dates";

describe("dates (UTC stored, IST shown)", () => {
  it("rolls over to the next day in India before UTC does", () => {
    // 20:00 UTC on 1 Dec = 01:30 IST on 2 Dec
    expect(todayIST("2026-12-01T20:00:00Z")).toBe("2026-12-02");
  });

  it("formats a date in English", () => {
    expect(formatDateIST("2026-12-02T06:00:00Z")).toBe("2 Dec 2026");
  });

  it("names the month in India time", () => {
    expect(formatMonthIST("2026-12-31T20:00:00Z")).toBe("January 2027");
    expect(formatMonthIST("2026-12-02T06:00:00Z", "hi")).toBe("दिसंबर 2026");
  });
});
