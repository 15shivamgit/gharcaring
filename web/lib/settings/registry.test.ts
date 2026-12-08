import { describe, expect, it } from "vitest";
import { defaultSettings, isSettingKey, resolveSetting, SETTING_GROUPS, settingPermission } from "./registry";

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

  it("flags (AC-T07): safe defaults, first tab; every key needs settings.edit", () => {
    const d = defaultSettings();
    expect(SETTING_GROUPS[0]).toBe("flags");
    expect([d.auto_dispatch_enabled, d.maintenance_mode, d.partner_signups_enabled, d.field_can_approve]).toEqual([true, false, true, false]);
    expect(d.customer_signups_paused_cities).toEqual([]);
    expect(d.maintenance_message.en).toMatch(/paused/);
    expect(resolveSetting("maintenance_message", { en: "Back soon", hi: "" })).toEqual(d.maintenance_message);
    expect(resolveSetting("customer_signups_paused_cities", [" Patna "])).toEqual(["Patna"]);
    expect(settingPermission("maintenance_mode")).toBe("settings.edit");
  });

  it("knows its keys", () => {
    expect(isSettingKey("warranty_days")).toBe(true);
    expect(isSettingKey("toString")).toBe(false);
    expect(isSettingKey("unknown")).toBe(false);
  });
});
