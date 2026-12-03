import { describe, expect, it } from "vitest";
import { distanceKm } from "./geo";

describe("distanceKm", () => {
  it("is 0 for the same point and symmetric", () => {
    const p = { lat: 25.4182, lng: 86.1272 };
    expect(distanceKm(p, p)).toBe(0);
    const q = { lat: 25.5941, lng: 85.1376 };
    expect(distanceKm(p, q)).toBeCloseTo(distanceKm(q, p), 9);
  });

  it("Begusarai → Patna is about 100 km", () => {
    const d = distanceKm({ lat: 25.4182, lng: 86.1272 }, { lat: 25.5941, lng: 85.1376 });
    expect(d).toBeGreaterThan(95);
    expect(d).toBeLessThan(110);
  });
});
