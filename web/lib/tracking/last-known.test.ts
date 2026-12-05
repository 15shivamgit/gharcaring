import { describe, expect, it } from "vitest";
import { isDue, toLastKnownFix } from "./last-known";

// The partner app's last-known location rules (P4-T06, 07-module-live-tracking §3).

const BEGUSARAI = { latitude: 25.418234567, longitude: 86.127198765, heading: null, accuracy: 35.4 };

describe("toLastKnownFix", () => {
  it("rounds coordinates to 5 decimals and accuracy to whole metres", () => {
    expect(toLastKnownFix(BEGUSARAI)).toEqual({ lat: 25.41823, lng: 86.1272, heading: null, accuracy: 35 });
  });

  it("keeps a heading as whole degrees 0–359 and drops NaN", () => {
    expect(toLastKnownFix({ ...BEGUSARAI, heading: 359.7 })?.heading).toBe(0);
    expect(toLastKnownFix({ ...BEGUSARAI, heading: 90.2 })?.heading).toBe(90);
    expect(toLastKnownFix({ ...BEGUSARAI, heading: Number.NaN })?.heading).toBeNull();
  });

  it("accepts a low-accuracy fix up to 1 km and drops worse ones", () => {
    expect(toLastKnownFix({ ...BEGUSARAI, accuracy: 1000 })?.accuracy).toBe(1000);
    expect(toLastKnownFix({ ...BEGUSARAI, accuracy: 1000.6 })).toBeNull();
    expect(toLastKnownFix({ ...BEGUSARAI, accuracy: null })?.accuracy).toBeNull();
  });

  it("drops positions outside India or not numbers", () => {
    expect(toLastKnownFix({ ...BEGUSARAI, latitude: 51.5, longitude: -0.12 })).toBeNull();
    expect(toLastKnownFix({ ...BEGUSARAI, latitude: Number.NaN })).toBeNull();
  });
});

describe("isDue", () => {
  it("sends at once, then once a minute", () => {
    expect(isDue(null, 1_000)).toBe(true);
    expect(isDue(1_000, 60_999)).toBe(false);
    expect(isDue(1_000, 61_000)).toBe(true);
  });
});
