import { describe, expect, it } from "vitest";
import { closeReasonInput, dateToIstLocal, followUpAt, istLocalToDate, leadErrorField, leadNoteInput, publicLeadInput, type PublicLeadInput } from "./lead";

// AC-T23 (09 §6.7b): what the public forms may send, and the staff inputs.

const base: PublicLeadInput = { form: "callback", source: "service_page", name: "  Ravi   Kumar ", phone: "98765 43210", city: "begusarai" };

function fieldOf(input: unknown): string {
  const result = publicLeadInput.safeParse(input);
  if (result.success) throw new Error("expected a failure");
  return leadErrorField(result.error);
}

describe("publicLeadInput", () => {
  it("a call-back: cleans the name, +91 phone, the city's name, the service; no email", () => {
    const lead = publicLeadInput.parse({ ...base, service: "ac-repair", email: "x@y.in", marketing: true, utm: { utm_source: " fb ", utm_medium: 3, other: "x" } });
    expect(lead).toEqual({
      type: "callback",
      source: "service_page",
      name: "Ravi Kumar",
      phone: "+919876543210",
      email: null,
      city: "Begusarai",
      message: null,
      service: "ac-repair",
      marketing: true,
      honeypot: false,
      utm: { utm_source: "fb" },
    });
  });

  it("contact: general or bulk / AMC; email kept; the message is required (10+)", () => {
    const contact = { ...base, form: "contact", source: "contact_page", message: "  My AC needs a service soon ", email: " a@b.in ", service: "ac-repair" };
    expect(publicLeadInput.parse(contact)).toMatchObject({ type: "contact", email: "a@b.in", message: "My AC needs a service soon", service: null, utm: null });
    expect(publicLeadInput.parse({ ...contact, topic: "bulk" }).type).toBe("bulk_amc");
    expect(fieldOf({ ...contact, message: "short" })).toBe("message");
    expect(fieldOf({ ...contact, message: undefined })).toBe("message");
    expect(fieldOf({ ...contact, message: "x".repeat(1001) })).toBe("message");
    expect(fieldOf({ ...contact, email: "nope" })).toBe("email");
    expect(publicLeadInput.parse({ ...contact, email: "" }).email).toBeNull();
  });

  it("Notify me from the PIN check: an area_interest lead whose message is the PIN (P4-T05)", () => {
    const area = { ...base, form: "area", source: "area_check", pincode: " 848 201 ", message: "ignored", service: "ac-repair" };
    expect(publicLeadInput.parse(area)).toMatchObject({ type: "area_interest", source: "area_check", message: "PIN 848201", service: null, email: null });
    expect(fieldOf({ ...area, pincode: undefined })).toBe("pincode");
    expect(fieldOf({ ...area, pincode: "012345" })).toBe("pincode");
    expect(fieldOf({ ...area, source: "service_page" })).toBe("source");
    expect(fieldOf({ ...base, source: "area_check" })).toBe("source");
  });

  it("a call-back without a service (the booking help on a page with none)", () => {
    expect(publicLeadInput.parse(base).service).toBeNull();
  });

  it("partner enquiry; 'other' city → no city; a filled honeypot is flagged", () => {
    const lead = publicLeadInput.parse({ ...base, form: "partner", source: "partner_page", city: "other", message: "Fridge, AC", website: "http://spam" });
    expect(lead).toMatchObject({ type: "partner_enquiry", city: null, message: "Fridge, AC", honeypot: true, service: null });
  });

  it("points at the bad field", () => {
    expect(fieldOf({ ...base, name: "R" })).toBe("name");
    expect(fieldOf({ ...base, phone: "12345" })).toBe("phone");
    expect(fieldOf({ ...base, city: "delhi" })).toBe("city");
    expect(fieldOf({ ...base, message: "x".repeat(501) })).toBe("message");
    // A form only posts from its own pages.
    expect(fieldOf({ ...base, source: "contact_page" })).toBe("source");
    expect(fieldOf({ ...base, form: "spam" })).toBe("form");
  });

  it("an issue without a path falls back to its message", () => {
    const result = publicLeadInput.safeParse("not an object");
    expect(result.success).toBe(false);
    expect(leadErrorField(result.error!)).toEqual(expect.any(String));
    expect(leadErrorField({ issues: [] } as never)).toBe("form");
    expect(leadErrorField({ issues: [{ path: [], message: "custom" }] } as never)).toBe("custom");
  });
});

describe("staff inputs", () => {
  it("a note is 1–1000 characters; a close reason 5–200", () => {
    expect(leadNoteInput.parse("  called, no answer ")).toBe("called, no answer");
    expect(leadNoteInput.safeParse("   ").success).toBe(false);
    expect(closeReasonInput.safeParse("spam").success).toBe(false);
    expect(closeReasonInput.parse("Not in our area")).toBe("Not in our area");
    expect(closeReasonInput.safeParse("x".repeat(201)).success).toBe(false);
  });

  it("India time ↔ instant", () => {
    expect(istLocalToDate("2026-12-09T15:30")?.toISOString()).toBe("2026-12-09T10:00:00.000Z");
    expect(istLocalToDate("2026-02-31T10:00")).toBeNull();
    expect(istLocalToDate("9 Dec, 3:30 pm")).toBeNull();
    expect(dateToIstLocal(new Date("2026-12-09T10:00:00Z"))).toBe("2026-12-09T15:30");
  });

  it("a follow-up must be ahead of now and within 90 days", () => {
    const now = new Date("2026-12-08T06:30:00Z"); // 12:00 IST
    expect(followUpAt("2026-12-08T13:00", now)?.toISOString()).toBe("2026-12-08T07:30:00.000Z");
    expect(followUpAt("2026-12-08T12:00", now)).toBeNull();
    expect(followUpAt("2027-03-08T12:00", now)?.toISOString()).toBe("2027-03-08T06:30:00.000Z");
    expect(followUpAt("2027-03-09T12:00", now)).toBeNull();
    expect(followUpAt(42, now)).toBeNull();
  });
});
