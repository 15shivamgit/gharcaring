import { describe, expect, it } from "vitest";
import { NOTIFICATION_TYPES } from "@/lib/notifications/catalog";
import {
  bookingSmsVars,
  isSmsTemplate,
  msg91Mobile,
  resendableTemplates,
  smsAmount,
  smsDate,
  smsMaxAgeMs,
  smsPhone,
  smsTemplateFor,
  smsText,
  wantsSms,
  SMS_TEMPLATES,
  type SmsFacts,
} from "./templates";

// P6-T10 (05 §3.1): which notification has an SMS twin, who gets it, and its variables.

const FACTS: SmsFacts = {
  code: "GC2612-00042",
  date: "2026-12-08",
  slot: "12_15",
  link: "https://gharcare.example/track?code=GC2612-00042",
  mechanicName: "Raju Sharma",
  mechanicPhone: "+919876543210",
  otp: "4821",
  totalDuePaise: 125_000,
};

describe("smsTemplateFor", () => {
  it("only the four customer steps and an approved re-visit have an SMS (pay-online's ending shares 'job done'); the start code rides on the assignment", () => {
    const withSms = NOTIFICATION_TYPES.filter((t) => smsTemplateFor(t) !== null);
    expect(Object.fromEntries(withSms.map((t) => [t, smsTemplateFor(t)]))).toEqual({
      booking_created: "booking_confirmed",
      booking_assigned: "technician_assigned",
      journey_started: "on_the_way",
      job_completed: "job_completed",
      payment_due: "job_completed",
      revisit_approved: "revisit_approved", // P8-T13
    });
  });

  it("knows its own templates", () => {
    for (const t of SMS_TEMPLATES) expect(isSmsTemplate(t)).toBe(true);
    expect(isSmsTemplate("estimate_ready")).toBe(false);
  });
});

describe("wantsSms", () => {
  const base = { source: "app" as const, hasPush: true, enabled: true, ready: true };
  it("an app booking with push gets the push", () => expect(wantsSms(base)).toBe(false));
  it("no push subscription → SMS", () => expect(wantsSms({ ...base, hasPush: false })).toBe(true));
  it("booked by phone, WhatsApp or at the counter → SMS even with push", () => {
    for (const source of ["phone", "whatsapp", "walk_in"] as const) expect(wantsSms({ ...base, source })).toBe(true);
  });
  it("never while staff turned status SMS off, or the template isn't set up", () => {
    expect(wantsSms({ ...base, hasPush: false, enabled: false })).toBe(false);
    expect(wantsSms({ ...base, source: "phone", ready: false })).toBe(false);
  });
});

describe("resendableTemplates", () => {
  it("follows the booking's status", () => {
    expect(resendableTemplates("pending", false)).toEqual(["booking_confirmed"]);
    expect(resendableTemplates("assigned", true)).toEqual(["booking_confirmed", "technician_assigned"]);
    expect(resendableTemplates("on_the_way", true)).toEqual(["booking_confirmed", "technician_assigned", "on_the_way"]);
    expect(resendableTemplates("arrived", true)).toEqual(["booking_confirmed", "technician_assigned"]);
    expect(resendableTemplates("in_repair", true)).toEqual(["booking_confirmed"]);
    expect(resendableTemplates("completed", true)).toEqual(["booking_confirmed", "job_completed"]);
    expect(resendableTemplates("cancelled", true)).toEqual([]);
  });

  it("nothing about a technician without one", () => {
    expect(resendableTemplates("assigned", false)).toEqual(["booking_confirmed"]);
    expect(resendableTemplates("on_the_way", false)).toEqual(["booking_confirmed"]);
  });
});

it("an old 'on the way' is not news; the rest keep for 12 h", () => {
  expect(smsMaxAgeMs("on_the_way")).toBe(30 * 60_000);
  expect(smsMaxAgeMs("booking_confirmed")).toBe(12 * 60 * 60_000);
});

describe("formatting (ASCII, DLT's 30 characters)", () => {
  it("date, amount and phone", () => {
    expect(smsDate("2026-12-08")).toBe("8 Dec");
    expect(smsAmount(125_000)).toBe("1,250");
    expect(smsAmount(125_050)).toBe("1,250.50");
    expect(smsAmount(0)).toBe("0");
    expect(smsPhone("+919876543210")).toBe("9876543210");
    expect(msg91Mobile("+919876543210")).toBe("919876543210");
  });

  it("text is cut to 30 ASCII characters; a name with no Latin letters falls back", () => {
    expect(smsText("  Raju   Sharma ", "Technician")).toBe("Raju Sharma");
    expect(smsText("राजू", "Technician")).toBe("Technician");
    expect(smsText("A".repeat(40), "x")).toHaveLength(30);
  });
});

describe("bookingSmsVars", () => {
  it("booking confirmed: code, day, slot, link", () => {
    expect(bookingSmsVars("booking_confirmed", FACTS)).toEqual({ code: "GC2612-00042", date: "8 Dec", slot: "12-3 PM", link: FACTS.link });
    expect(bookingSmsVars("booking_confirmed", { ...FACTS, slot: "09_12" })?.slot).toBe("9 AM-12 PM");
  });

  it("technician assigned: name, phone and the start code — or nothing while one is missing", () => {
    expect(bookingSmsVars("technician_assigned", FACTS)).toEqual({ code: "GC2612-00042", name: "Raju Sharma", phone: "9876543210", otp: "4821" });
    expect(bookingSmsVars("technician_assigned", { ...FACTS, mechanicName: null })).toBeNull();
    expect(bookingSmsVars("technician_assigned", { ...FACTS, mechanicPhone: null })).toBeNull();
    expect(bookingSmsVars("technician_assigned", { ...FACTS, otp: null })).toBeNull();
  });

  it("on the way and job done", () => {
    expect(bookingSmsVars("on_the_way", FACTS)).toEqual({ code: "GC2612-00042", name: "Raju Sharma" });
    expect(bookingSmsVars("on_the_way", { ...FACTS, mechanicName: null })).toBeNull();
    expect(bookingSmsVars("job_completed", FACTS)).toEqual({ code: "GC2612-00042", amount: "1,250" });
  });

  it("re-visit approved: code, day and slot (P8-T13)", () => {
    expect(bookingSmsVars("revisit_approved", FACTS)).toEqual({ code: "GC2612-00042", date: "8 Dec", slot: "12-3 PM" });
  });

  it("every value but the link fits DLT's 30 characters and is plain ASCII", () => {
    for (const t of ["booking_confirmed", "technician_assigned", "on_the_way", "job_completed"] as const) {
      for (const [k, v] of Object.entries(bookingSmsVars(t, { ...FACTS, slot: "09_12", mechanicName: "B".repeat(50) })!)) {
        expect(v).toMatch(/^[\x20-\x7E]+$/);
        if (k !== "link") expect(v.length).toBeLessThanOrEqual(30);
      }
    }
  });
});
