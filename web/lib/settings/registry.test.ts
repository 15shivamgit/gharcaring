import { describe, expect, it } from "vitest";
import { defaultSettings, isSettingKey, resolveSetting } from "./registry";

describe("settings registry", () => {
  it("has the documented defaults", () => {
    const d = defaultSettings();
    expect(d.warranty_days).toBe(30);
    expect(d.late_cancel_fee_paise).toBe(4900);
    expect(d.slots_enabled).toEqual(["09_12", "12_15", "15_18"]);
  });

  it("uses a stored value only when it is valid", () => {
    expect(resolveSetting("warranty_days", 45)).toBe(45);
    expect(resolveSetting("warranty_days", "45")).toBe(30);
    expect(resolveSetting("slots_enabled", ["09_12", "nightly"])).toEqual(["09_12", "12_15", "15_18"]);
    expect(resolveSetting("support_phone", "+919876543210")).toBe("+919876543210");
    expect(resolveSetting("support_phone", "12345")).toBe("");
    expect(resolveSetting("commission_percent", undefined)).toBe(20);
  });

  it("knows its keys", () => {
    expect(isSettingKey("warranty_days")).toBe(true);
    expect(isSettingKey("toString")).toBe(false);
    expect(isSettingKey("unknown")).toBe(false);
  });
});
