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

  it("business details for invoices (P7-T07): a name, an optional address, a GSTIN only in its 15-character shape", () => {
    const d = defaultSettings();
    expect([d.business_name, d.business_address, d.business_gstin]).toEqual(["GharCare", "", ""]);
    expect(resolveSetting("business_gstin", "10ABCDE1234F1Z5")).toBe("10ABCDE1234F1Z5");
    expect(resolveSetting("business_gstin", "10abcde1234f1z5")).toBe("");
    expect(resolveSetting("business_gstin", "10ABCDE1234F1Y5")).toBe("");
    expect(resolveSetting("business_name", "  ")).toBe("GharCare");
    expect(SETTING_GROUPS).toContain("business");
  });

  it("referrals (P9-T02): off by default with DRAFT amounts; limits enforced", () => {
    const d = defaultSettings();
    expect([d.referral_enabled, d.referral_new_discount_paise, d.referral_reward_paise, d.referral_reward_valid_days, d.referral_monthly_cap]).toEqual([false, 5000, 5000, 90, 10]);
    expect(resolveSetting("referral_reward_valid_days", 0)).toBe(90);
    expect(resolveSetting("referral_new_discount_paise", 200_000)).toBe(5000);
    expect(SETTING_GROUPS.indexOf("referrals")).toBe(SETTING_GROUPS.indexOf("partners") + 1);
  });

  it("late-cancel fee collection (P7-T08): paid online by default; a yes/no", () => {
    expect(defaultSettings().late_cancel_fee_next_booking).toBe(false);
    expect(resolveSetting("late_cancel_fee_next_booking", true)).toBe(true);
    expect(resolveSetting("late_cancel_fee_next_booking", "yes")).toBe(false);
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
