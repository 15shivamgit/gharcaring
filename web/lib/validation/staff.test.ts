import { describe, expect, it } from "vitest";
import { staffAccessInput, staffDeactivateReason, staffInviteInput } from "./staff";

describe("staff input", () => {
  it("normalises the phone and name, sorts and de-duplicates the cities", () => {
    const parsed = staffInviteInput.parse({ phone: "98765 43210", fullName: "  Desk Agent ", staffRole: "ops_agent", cities: ["Patna", "Begusarai", "Patna"] });
    expect(parsed).toEqual({ phone: "+919876543210", fullName: "Desk Agent", staffRole: "ops_agent", cities: ["Begusarai", "Patna"] });
  });

  it("allows no cities (every city)", () => {
    expect(staffAccessInput.parse({ staffRole: "finance", cities: [] })).toEqual({ staffRole: "finance", cities: [] });
  });

  it("refuses an unknown role, a city we don't serve, a bad number or a short name", () => {
    expect(staffAccessInput.safeParse({ staffRole: "owner", cities: [] }).success).toBe(false);
    expect(staffAccessInput.safeParse({ staffRole: "finance", cities: ["Delhi"] }).success).toBe(false);
    expect(staffInviteInput.safeParse({ phone: "12345", fullName: "Desk Agent", staffRole: "finance", cities: [] }).success).toBe(false);
    expect(staffInviteInput.safeParse({ phone: "9876543210", fullName: "D", staffRole: "finance", cities: [] }).success).toBe(false);
  });

  it("needs a deactivation reason", () => {
    expect(staffDeactivateReason.safeParse("  ").success).toBe(false);
    expect(staffDeactivateReason.parse(" left the company ")).toBe("left the company");
  });
});
