import { describe, expect, it } from "vitest";
import { formatPhoneDisplay, supportContactFrom, telHref, whatsappHref } from "./links";
import { defaultSettings } from "@/lib/settings/registry";

// P2-T12: support links built from app_settings.

describe("support links", () => {
  it("no number set → no phone, no WhatsApp", () => {
    expect(supportContactFrom(defaultSettings())).toMatchObject({ phone: null, whatsapp: null });
  });

  it("WhatsApp falls back to the support phone, or uses its own number", () => {
    const base = { ...defaultSettings(), support_phone: "+919876543210" };
    expect(supportContactFrom(base).whatsapp).toBe("+919876543210");
    expect(supportContactFrom({ ...base, support_whatsapp: "+918888877777" }).whatsapp).toBe("+918888877777");
  });

  it("builds tel: and wa.me links; the message is URL-encoded and keeps the booking code", () => {
    expect(telHref("+919876543210")).toBe("tel:+919876543210");
    const href = whatsappHref("+919876543210", "Namaste GharCare! I need help with my booking GC2612-00042.");
    expect(href.startsWith("https://wa.me/919876543210?text=")).toBe(true);
    expect(new URL(href).searchParams.get("text")).toBe("Namaste GharCare! I need help with my booking GC2612-00042.");
    expect(new URL(whatsappHref("+919876543210", "बुकिंग GC1 & मदद")).searchParams.get("text")).toBe("बुकिंग GC1 & मदद");
  });

  it("formats an Indian number for display", () => {
    expect(formatPhoneDisplay("+919876543210")).toBe("+91 98765 43210");
    expect(formatPhoneDisplay("12345")).toBe("12345");
  });
});
