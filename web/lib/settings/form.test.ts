import { describe, expect, it } from "vitest";
import { defaultSettings } from "./registry";
import { changedSettings, fromFormValue, normalizePhone, toFormValues } from "./form";

describe("settings form values", () => {
  const loaded = defaultSettings();

  it("round-trips every default unchanged", () => {
    expect(changedSettings(loaded, toFormValues(loaded))).toEqual({});
  });

  it("money is typed in rupees and sent in paise", () => {
    const form = toFormValues(loaded);
    expect(form.late_cancel_fee_paise).toBe("49");
    expect(fromFormValue("late_cancel_fee_paise", "59.5")).toBe(5950);
    expect(changedSettings(loaded, { ...form, late_cancel_fee_paise: "59" })).toEqual({ late_cancel_fee_paise: { from: 4900, to: 5900 } });
  });

  it("numbers, slots in the usual order, weights and greetings", () => {
    const form = toFormValues(loaded);
    const changes = changedSettings(loaded, {
      ...form,
      offer_timeout_seconds: " 120 ",
      slots_enabled: ["15_18", "09_12"],
      dispatch_score_weights: { distance: "0.5", rating: "0.3", acceptance: "0.2", inHouse: "0" },
      whatsapp_greeting: { en: " Hi ", hi: "नमस्ते" },
    });
    expect(changes.offer_timeout_seconds).toEqual({ from: 90, to: 120 });
    expect(changes.slots_enabled).toEqual({ from: ["09_12", "12_15", "15_18"], to: ["09_12", "15_18"] });
    expect(changes.dispatch_score_weights?.to).toEqual({ distance: 0.5, rating: 0.3, acceptance: 0.2, inHouse: 0 });
    expect(changes.whatsapp_greeting?.to).toEqual({ en: "Hi", hi: "नमस्ते" });
  });

  it("flags and cities (AC-T07): switches as booleans; cities ticked once each, in one order", () => {
    const form = toFormValues(loaded);
    expect(form.auto_dispatch_enabled).toBe(true);
    expect(form.customer_signups_paused_cities).toEqual([]);
    const changes = changedSettings(loaded, { ...form, maintenance_mode: true, customer_signups_paused_cities: ["Patna", "Begusarai", "Patna"] });
    expect(changes).toEqual({ maintenance_mode: { from: false, to: true }, customer_signups_paused_cities: { from: [], to: ["Begusarai", "Patna"] } });
    expect(changedSettings({ ...loaded, customer_signups_paused_cities: ["Begusarai", "Patna"] }, { ...form, customer_signups_paused_cities: ["Patna", "Begusarai"] })).toEqual({});
  });

  it("a cleared number is sent as null so the server refuses it", () => {
    expect(changedSettings(loaded, { ...toFormValues(loaded), dispatch_radius_km: "" })).toEqual({ dispatch_radius_km: { from: 10, to: null } });
  });

  it("phones: 10 digits get +91; empty stays empty; anything else is sent as typed", () => {
    expect(normalizePhone("98765 43210")).toBe("+919876543210");
    expect(normalizePhone("919876543210")).toBe("+919876543210");
    expect(normalizePhone("+919876543210")).toBe("+919876543210");
    expect(normalizePhone("")).toBe("");
    expect(normalizePhone("12345")).toBe("12345");
  });
});
