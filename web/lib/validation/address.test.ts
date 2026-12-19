import { describe, expect, it } from "vitest";
import { addressErrors, addressInput } from "./address";

const valid = {
  label: " Home ",
  line1: "House 12,  Ward 5",
  area: "Vishnupur",
  landmark: "  ",
  city: "Begusarai",
  pincode: "851 101",
};

describe("addressInput", () => {
  it("normalises spaces, empty landmark → null, PIN without spaces", () => {
    expect(addressInput.parse(valid)).toEqual({
      label: "Home",
      line1: "House 12, Ward 5",
      area: "Vishnupur",
      landmark: null,
      city: "Begusarai",
      pincode: "851101",
    });
  });

  it("an empty required field says 'required'", () => {
    const result = addressInput.safeParse({ ...valid, line1: "  ", pincode: "" });
    expect(addressErrors(result.error!)).toEqual({ line1: "required", pincode: "required" });
  });

  it.each(["85110", "8511011", "051101", "85A101"])("rejects PIN %s", (pincode) => {
    const result = addressInput.safeParse({ ...valid, pincode });
    expect(result.success).toBe(false);
    expect(addressErrors(result.error!)).toEqual({ pincode: "invalidPincode" });
  });

  it("maps each field to an error key", () => {
    const result = addressInput.safeParse({ ...valid, label: "", line1: "x", area: "a".repeat(121) });
    expect(addressErrors(result.error!)).toEqual({ label: "required", line1: "tooShort", area: "tooLong" });
    const missing = addressInput.safeParse({ ...valid, city: undefined });
    expect(addressErrors(missing.error!)).toEqual({ city: "invalid" });
  });

  it("rejects unknown fields (userId, isDefault, id …)", () => {
    expect(addressInput.safeParse({ ...valid, userId: "x" }).success).toBe(false);
    expect(addressInput.safeParse({ ...valid, isDefault: true }).success).toBe(false);
  });

  it("accepts an optional map pin within range", () => {
    expect(addressInput.safeParse({ ...valid, lat: 25.4182, lng: 86.1272 }).success).toBe(true);
    expect(addressInput.safeParse({ ...valid, lat: 95, lng: 86 }).success).toBe(false);
  });

  it("takes the pin as both or neither (P4-T04)", () => {
    expect(addressInput.safeParse({ ...valid, lat: null, lng: null }).success).toBe(true);
    for (const half of [{ lat: 25.4 }, { lng: 86.1 }, { lat: 25.4, lng: null }, { lat: null, lng: 86.1 }]) {
      const result = addressInput.safeParse({ ...valid, ...half });
      expect(addressErrors(result.error!)).toEqual({ lat: "invalid" });
    }
  });
});
