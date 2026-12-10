import { describe, expect, it } from "vitest";
import { BROADCAST_MAX_AHEAD_MS, BROADCAST_PAST_GRACE_MS, audienceKey, istDay, istLocalToIso, normalAudience, sendTime } from "./broadcasts";

// AC-T08 (09 §6.6): the audience as stored, the daily-limit key and day, the send time.

describe("broadcast rules", () => {
  it("stores cities and skills sorted and unique; skills only for partners", () => {
    expect(normalAudience({ to: "partners", cities: ["Patna", "Begusarai", "Patna"], skills: ["b", "a"] })).toEqual({ to: "partners", cities: ["Begusarai", "Patna"], skills: ["a", "b"] });
    expect(normalAudience({ to: "customers", cities: [], skills: ["a"] })).toEqual({ to: "customers", cities: [], skills: [] });
  });

  it("one key per audience", () => {
    expect(audienceKey({ to: "partners", cities: ["Begusarai"], skills: [] })).toBe("partners|Begusarai|");
    expect(audienceKey({ to: "customers", cities: [], skills: [] })).toBe("customers||");
    expect(audienceKey({ to: "partners", cities: ["x".repeat(300)], skills: [] })).toHaveLength(255);
  });

  it("the India day around a time", () => {
    // 10 Dec 2026, 23:00 IST = 17:30 UTC → 10 Dec 00:00 IST = 9 Dec 18:30 UTC.
    expect(istDay(new Date("2026-12-10T17:30:00Z"))).toEqual({ start: new Date("2026-12-09T18:30:00Z"), end: new Date("2026-12-10T18:30:00Z") });
    // 11 Dec 00:30 IST belongs to the 11th.
    expect(istDay(new Date("2026-12-10T19:00:00Z")).start).toEqual(new Date("2026-12-10T18:30:00Z"));
  });

  it("send time: now, a time just past, up to 30 days ahead", () => {
    const now = new Date("2026-12-10T06:00:00Z");
    expect(sendTime(undefined, now)).toBe(now);
    expect(sendTime(new Date(now.getTime() - BROADCAST_PAST_GRACE_MS + 1000).toISOString(), now)).toBe(now);
    expect(sendTime(new Date(now.getTime() - BROADCAST_PAST_GRACE_MS - 1000).toISOString(), now)).toBeNull();
    expect(sendTime("2026-12-11T10:00:00+05:30", now)).toEqual(new Date("2026-12-11T04:30:00Z"));
    expect(sendTime(new Date(now.getTime() + BROADCAST_MAX_AHEAD_MS + 1000).toISOString(), now)).toBeNull();
  });

  it("a datetime-local value is India time", () => {
    expect(istLocalToIso("2026-12-12T18:30")).toBe("2026-12-12T18:30:00+05:30");
    expect(istLocalToIso("")).toBeNull();
    expect(istLocalToIso("2026-12-12")).toBeNull();
  });
});
