import { describe, expect, it } from "vitest";
import { areaErrors, areaInput } from "./areas";

// P4-T05 (03 `service_areas`): the admin area form's input.

const ok = { city: "Begusarai", centerLat: "25.41823456", centerLng: 86.1272, radiusKm: "15.555", isActive: true };

describe("areaInput", () => {
  it("takes typed-in numbers and rounds them", () => {
    expect(areaInput.parse(ok)).toEqual({ city: "Begusarai", centerLat: 25.418235, centerLng: 86.1272, radiusKm: 15.56, isActive: true });
  });

  it("maps each bad field to its error key", () => {
    const result = areaInput.safeParse({ city: "Delhi", centerLat: "", centerLng: 120, radiusKm: "0.2", isActive: true });
    expect(result.success).toBe(false);
    expect(areaErrors(result.error!)).toEqual({ city: "city", centerLat: "required", centerLng: "outOfRange", radiusKm: "outOfRange" });
    const big = areaInput.safeParse({ ...ok, radiusKm: 51, centerLat: "abc" });
    expect(areaErrors(big.error!)).toEqual({ centerLat: "required", radiusKm: "outOfRange" });
  });

  it("refuses unknown fields and a missing switch", () => {
    const extra = areaInput.safeParse({ ...ok, id: "x" });
    expect(extra.success).toBe(false);
    expect(areaErrors(extra.error!)).toEqual({});
    expect(areaErrors(areaInput.safeParse({ ...ok, isActive: "yes" }).error!)).toEqual({ isActive: "required" });
  });
});
