import { describe, expect, it } from "vitest";
import { cityKeyOf } from "./cities";

describe("cityKeyOf", () => {
  it("matches a stored city name in either language, ignoring case and spaces", () => {
    expect(cityKeyOf("Begusarai")).toBe("begusarai");
    expect(cityKeyOf("  patna ")).toBe("patna");
    expect(cityKeyOf("बेगूसराय")).toBe("begusarai");
  });

  it("null for nothing or a place not in the list", () => {
    expect(cityKeyOf(null)).toBeNull();
    expect(cityKeyOf(undefined)).toBeNull();
    expect(cityKeyOf("  ")).toBeNull();
    expect(cityKeyOf("Ranchi")).toBeNull();
  });
});
