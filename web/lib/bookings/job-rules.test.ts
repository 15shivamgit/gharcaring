import { describe, expect, it } from "vitest";
import { addressForTechnician, journeyOpensAt, phonesVisible, streetVisible } from "./job-rules";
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

  it("the street line: while the job is on and 7 days after it was completed or cancelled (Q19)", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const job = (status: Parameters<typeof streetVisible>[0]["status"], completedAt: Date | null = null, cancelledAt: Date | null = null) =>
      streetVisible({ status, completedAt, cancelledAt }, now);
    for (const s of ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"] as const) expect(job(s)).toBe(true);
    expect(job("pending")).toBe(false);
    expect(job("completed", new Date("2026-12-03T12:00:01Z"))).toBe(true);
    expect(job("completed", new Date("2026-12-03T12:00:00Z"))).toBe(false);
    expect(job("completed")).toBe(false);
    expect(job("cancelled", null, new Date("2026-12-03T12:00:01Z"))).toBe(true);
    expect(job("cancelled", null, new Date("2026-12-03T12:00:00Z"))).toBe(false);
    expect(job("cancelled")).toBe(false);
    expect(streetVisible({ status: "completed", completedAt: new Date(), cancelledAt: null })).toBe(true);

    const address = { label: "Home", line1: "Ward 12", area: "Vishnupur", landmark: "Durga Mandir", city: "Begusarai", pincode: "851101" };
    expect(addressForTechnician(address, true)).toBe(address);
    expect(addressForTechnician(address, false)).toEqual({ ...address, line1: "", landmark: null });
  });

  it("distances read naturally", () => {
    expect(formatDistance(42, "en")).toBe("42 m");
    expect(formatDistance(950, "en")).toBe("950 m");
    expect(formatDistance(1234, "en")).toBe("1.2 km");
    expect(formatDistance(12_600, "hi")).toBe("12.6 km");
  });
});
