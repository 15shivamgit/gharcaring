import { describe, expect, it } from "vitest";
import { NO_CHOICES, asksMarketing, nextOptInAt, readMessageChoices } from "./message-choices";
import { messageChoicesInput } from "@/lib/validation/message-choices";

describe("message choices", () => {
  it("are both off by default", () => {
    expect(NO_CHOICES).toEqual({ marketing: false, whatsapp: false });
  });

  it("read ticked boxes from a form", () => {
    const form = new FormData();
    expect(readMessageChoices(form)).toEqual({ marketing: false, whatsapp: false });
    form.set("whatsapp", "on");
    expect(readMessageChoices(form)).toEqual({ marketing: false, whatsapp: true });
    form.set("marketing", "on");
    form.set("whatsapp", "yes");
    expect(readMessageChoices(form)).toEqual({ marketing: true, whatsapp: false });
  });

  it("accept only two booleans", () => {
    expect(messageChoicesInput.safeParse({ marketing: true, whatsapp: false }).success).toBe(true);
    expect(messageChoicesInput.safeParse({ marketing: "on", whatsapp: false }).success).toBe(false);
    expect(messageChoicesInput.safeParse({ marketing: true }).success).toBe(false);
    expect(messageChoicesInput.safeParse({ marketing: true, whatsapp: true, email: true }).success).toBe(false);
  });

  it("ask only customers about offers", () => {
    expect(asksMarketing("customer")).toBe(true);
    expect(asksMarketing("mechanic")).toBe(false);
    expect(asksMarketing("admin")).toBe(false);
    expect(asksMarketing(null)).toBe(false);
  });

  it("keep the first opt-in time and clear it when unticked", () => {
    const first = new Date("2026-12-01T10:00:00Z");
    const now = new Date("2026-12-15T10:00:00Z");
    expect(nextOptInAt(null, true, now)).toBe(now);
    expect(nextOptInAt(first, true, now)).toBe(first);
    expect(nextOptInAt(first, false, now)).toBeNull();
    expect(nextOptInAt(null, false, now)).toBeNull();
  });
});
