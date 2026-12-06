import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import {
  LONG_TTL_S,
  NOTIFICATION_TYPES,
  OFFER_FALLBACK_TTL_S,
  SHORT_TTL_S,
  bodyKey,
  formatDistance,
  isNotificationType,
  noticePath,
  noticeText,
  noticeTopic,
  noticeTtlSeconds,
  noticeUrgency,
  titleKey,
} from "./catalog";

// P6-T03: the notification types, their push settings and their text (06 §13).

const BOOKING = "0193a5e2-7c4b-7d3e-9f00-123456789abc";
const FULL = {
  code: "GC2612-00042",
  service_en: "AC Repair",
  service_hi: "एसी रिपेयर",
  date: "2026-12-10",
  slot: "12_15",
  area: "Ward 12",
  name: "Ravi Kumar",
  amountPaise: 125000,
  distance: "2.4 km",
  minutes: 14,
  attempts: 5,
  seconds: 90,
};

describe("notification texts", () => {
  it.each(NOTIFICATION_TYPES)("%s: every placeholder is filled, in English and Hindi", (type) => {
    for (const [locale, m] of [["en", en], ["hi", hi]] as const) {
      const { title, body } = noticeText(type, FULL, locale, m);
      expect(title.length).toBeGreaterThan(0);
      expect(body.length).toBeGreaterThan(0);
      expect(`${title} ${body}`).not.toMatch(/[{}]/);
    }
  });

  it("the service and date in the reader's language; money and the technician's name", () => {
    expect(noticeText("booking_assigned", FULL, "en", en)).toEqual({
      title: "Technician assigned",
      body: `Ravi Kumar will come for your AC Repair booking on Thu, 10 Dec, ${en.slots["12_15"]}.`,
    });
    const inHindi = noticeText("booking_assigned", FULL, "hi", hi).body;
    expect(inHindi).toContain("एसी रिपेयर");
    expect(inHindi).not.toContain("AC Repair");
    expect(inHindi).toContain(hi.slots["12_15"]);
    expect(noticeText("estimate_ready", FULL, "en", en).title).toBe("Estimate ₹1,250 — please review");
  });

  it("falls back: English names without a Hindi one, an unknown slot as is, no name → your technician", () => {
    const params = { service_en: "AC Repair", date: "2026-12-10", slot: "07_09" };
    expect(noticeText("booking_assigned", params, "hi", hi).body).toBe(`${hi.notifications.yourTechnician} गुरु, 10 दिस॰, 07_09 को आपकी AC Repair बुकिंग के लिए आएँगे।`);
    expect(noticeText("journey_started", {}, "en", en).body).toBe("Your technician is on the way. Follow them in the app.");
  });

  it("keys and known types", () => {
    expect(titleKey("offer_sent")).toBe("notifications.offer_sent.title");
    expect(bodyKey("offer_sent")).toBe("notifications.offer_sent.body");
    expect(isNotificationType("set_offline")).toBe(true);
    expect(isNotificationType("payment_recorded")).toBe(false);
    expect(isNotificationType("toString")).toBe(false);
  });

  it("distance", () => {
    expect(formatDistance(812.4)).toBe("812 m");
    expect(formatDistance(2440)).toBe("2.4 km");
  });
});

describe("push settings per type", () => {
  it("TTL: the offer's seconds, else the default; 1 h for the urgent ones; 12 h for the rest", () => {
    expect(noticeTtlSeconds("offer_sent", { seconds: 60 })).toBe(60);
    expect(noticeTtlSeconds("offer_sent", { seconds: 0 })).toBe(OFFER_FALLBACK_TTL_S);
    expect(noticeTtlSeconds("offer_sent", { seconds: "90" })).toBe(OFFER_FALLBACK_TTL_S);
    expect(noticeTtlSeconds("technician_arrived", {})).toBe(SHORT_TTL_S);
    expect(noticeTtlSeconds("set_offline", {})).toBe(SHORT_TTL_S);
    expect(noticeTtlSeconds("booking_assigned", {})).toBe(LONG_TTL_S);
  });

  it("urgency", () => {
    expect(["offer_sent", "journey_started", "technician_arrived", "booking_needs_staff", "otp_locked"].map((t) => noticeUrgency(t as never))).toEqual(Array(5).fill("high"));
    expect(noticeUrgency("job_completed")).toBe("normal");
  });

  it("the page a tap opens", () => {
    expect(noticePath("estimate_ready", BOOKING, "hi")).toBe(`/hi/app/bookings/${BOOKING}`);
    expect(noticePath("booking_created", null, "en")).toBe("/en/app");
    expect(noticePath("otp_locked", BOOKING, "en")).toBe(`/en/admin/bookings/${BOOKING}`);
    expect(noticePath("booking_needs_staff", null, "en")).toBe("/en/admin");
    expect(noticePath("job_assigned", BOOKING, "hi")).toBe(`/hi/partner/jobs/${BOOKING}`);
    expect(noticePath("job_assigned", null, "en")).toBe("/en/partner");
    expect(noticePath("job_removed", BOOKING, "en")).toBe("/en/partner/jobs");
    expect(noticePath("offer_sent", BOOKING, "en")).toBe("/en/partner");
    expect(noticePath("set_offline", null, "hi")).toBe("/hi/partner");
  });

  it("topic and tag: the booking, else the type", () => {
    expect(noticeTopic("journey_started", BOOKING)).toBe("0193a5e27c4b7d3e9f00123456789abc");
    expect(noticeTopic("set_offline", null)).toBe("set_offline");
  });
});
