import { describe, expect, it } from "vitest";
import { journeyOpensAt, phonesVisible } from "./job-rules";
import { formatDistance } from "@/lib/utils/geo";

describe("job rules (06 §2, NFR-S-05)", () => {
  it("Start journey opens 2 h before the slot (IST)", () => {
    expect(journeyOpensAt("2026-12-10", "09_12").toISOString()).toBe("2026-12-10T01:30:00.000Z"); // 7:00 IST
    expect(journeyOpensAt("2026-12-10", "15_18").toISOString()).toBe("2026-12-10T07:30:00.000Z"); // 13:00 IST
  });

  it("both numbers (customer's, technician's): from assigned until 24 h after completion, never when cancelled", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    for (const s of ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"] as const) {
      expect(phonesVisible(s, null, now)).toBe(true);
    }
    expect(phonesVisible("pending", null, now)).toBe(false);
    expect(phonesVisible("cancelled", null, now)).toBe(false);
    expect(phonesVisible("completed", new Date("2026-12-09T12:00:01Z"), now)).toBe(true);
    expect(phonesVisible("completed", new Date("2026-12-09T12:00:00Z"), now)).toBe(false);
    expect(phonesVisible("completed", null, now)).toBe(false);
  });

  it("distances read naturally", () => {
    expect(formatDistance(42, "en")).toBe("42 m");
    expect(formatDistance(950, "en")).toBe("950 m");
    expect(formatDistance(1234, "en")).toBe("1.2 km");
    expect(formatDistance(12_600, "hi")).toBe("12.6 km");
  });
});
