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
  isEditableType,
  isNotificationType,
  noticeAudience,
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
  count: 2,
  items: "SMS, cron dispatch",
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
  reason: "Please reach customers on time.",
  until_en: "11 Dec, 12:30 pm",
  until_hi: "11 दिस॰, 12:30 pm",
  title_en: "Training on Sunday",
  title_hi: "रविवार को ट्रेनिंग",
  body_en: "Come at 10 am.",
  body_hi: "सुबह 10 बजे आएँ।",
  plan_en: "AC Care",
  plan_hi: "एसी केयर",
  left: 1,
  visits: 2,
  ends_en: "24 Dec 2027",
  ends_hi: "24 दिस॰ 2027",
  text: "Gate no. 2",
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

  it("reminders (P6-T05): {slot} is the slot's label, in the reader's language, with or without a date", () => {
    expect(noticeText("visit_reminder", FULL, "en", en)).toEqual({
      title: `Technician visit today, ${en.slots["12_15"]}`,
      body: `Ravi Kumar will come between ${en.slots["12_15"]} for your AC Repair booking. Booking ID GC2612-00042.`,
    });
    expect(noticeText("job_reminder", { service_hi: "एसी रिपेयर", area: "Ward 12", slot: "09_12", code: "GC1" }, "hi", hi).body).toBe(
      `एसी रिपेयर · Ward 12 · ${hi.slots["09_12"]}। निकलते समय ऐप में “सफ़र शुरू करें” दबाएँ। बुकिंग ID GC1।`,
    );
    expect(noticeText("job_not_started", FULL, "en", en).body).toBe(
      `GC2612-00042 · AC Repair · ${en.slots["12_15"]}: 14 min into the slot and Ravi Kumar hasn't started the journey. Call the technician.`,
    );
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
    for (const type of ["visit_reminder", "job_reminder", "job_not_started"] as const) expect(noticeTtlSeconds(type, {})).toBe(SHORT_TTL_S);
    expect(noticeTtlSeconds("booking_assigned", {})).toBe(LONG_TTL_S);
  });

  it("urgency", () => {
    expect(["offer_sent", "journey_started", "technician_arrived", "booking_needs_staff", "otp_locked", "job_not_started", "ops_alert"].map((t) => noticeUrgency(t as never))).toEqual(Array(7).fill("high"));
    expect(["job_completed", "visit_reminder", "job_reminder"].map((t) => noticeUrgency(t as never))).toEqual(Array(3).fill("normal"));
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
    expect(noticePath("visit_reminder", BOOKING, "en")).toBe(`/en/app/bookings/${BOOKING}`);
    expect(noticePath("job_completed", BOOKING, "hi")).toBe(`/hi/app/bookings/${BOOKING}/review`);
    expect(noticePath("job_completed", null, "en")).toBe("/en/app");
    expect(noticePath("job_reminder", BOOKING, "hi")).toBe(`/hi/partner/jobs/${BOOKING}`);
    expect(noticePath("job_not_started", BOOKING, "en")).toBe(`/en/admin/bookings/${BOOKING}`);
    expect(noticePath("ops_alert", null, "hi")).toBe("/hi/admin/health"); // P8-T08
    expect(noticeText("ops_alert", { count: 2, items: "SMS, cron dispatch" }, "en", en).body).toBe("2 checks are red on Integrations health: SMS, cron dispatch. Open it to see what to do.");
    // P7-T02: pay on the booking itself; the technician's "paid online" opens the job.
    expect(noticePath("payment_due", BOOKING, "hi")).toBe(`/hi/app/bookings/${BOOKING}`);
    expect(noticePath("payment_received", BOOKING, "en")).toBe(`/en/partner/jobs/${BOOKING}`);
  });

  it("a broadcast opens its link on our site, in the reader's language; anything else opens the app", () => {
    expect(noticePath("broadcast_partner", null, "hi", { link: "/partner/jobs" })).toBe("/hi/partner/jobs");
    expect(noticePath("broadcast_customer", null, "en", { link: "/app/book/ac-repair?from=push" })).toBe("/en/app/book/ac-repair?from=push");
    expect(noticePath("broadcast_customer", null, "en", { link: "//evil.example" })).toBe("/en/app");
    expect(noticePath("broadcast_customer", null, "en", { link: "https://evil.example" })).toBe("/en/app");
    expect(noticePath("broadcast_partner", null, "en")).toBe("/en/partner");
    expect(noticePath("booking_created", BOOKING, "en", { link: "/app" })).toBe(`/en/app/bookings/${BOOKING}`);
  });

  it("care plan reminders (P9-T10) open the plan's receipt; a bad id opens the plans list", () => {
    expect(noticePath("plan_visit_due", null, "hi", { customerPlanId: BOOKING })).toBe(`/hi/app/plans/${BOOKING}`);
    expect(noticePath("plan_ended", null, "en", { customerPlanId: "../x" })).toBe("/en/app/plans");
    expect(noticePath("plan_ending", null, "en")).toBe("/en/app/plans");
    expect(noticeTtlSeconds("plan_ending", {})).toBe(LONG_TTL_S);
    expect(noticeAudience("plan_ended")).toBe("customer");
    expect(noticeTopic("plan_visit_due", null)).toBe("plan_visit_due");
    expect(noticeTopic("plan_visit_due", null, { customerPlanId: BOOKING })).toBe("0193a5e27c4b7d3e9f00123456789abc");
    expect(noticeTopic("plan_ended", null, { customerPlanId: "../x" })).toBe("plan_ended");
    expect(noticeTopic("set_offline", null, { customerPlanId: BOOKING })).toBe("set_offline");
    expect(noticeText("plan_ending", FULL, "en", en)).toEqual({
      title: "AC Care ends on 24 Dec 2027",
      body: "Visits left on it: 1 of 2. Any visit you book has no visit fee until then.",
    });
    expect(noticeText("plan_visit_due", FULL, "hi", hi).title).toBe("एसी रिपेयर विज़िट का समय");
  });

  it("chat notices (P9-T11) open the chat, keep a topic of their own and aren't templates", () => {
    expect(noticePath("chat_message", BOOKING, "hi")).toBe(`/hi/app/bookings/${BOOKING}?chat=1`);
    expect(noticePath("job_chat_message", BOOKING, "en")).toBe(`/en/partner/jobs/${BOOKING}?chat=1`);
    expect(noticePath("job_chat_message", null, "en")).toBe("/en/partner");
    const topic = noticeTopic("chat_message", BOOKING);
    expect(topic).toBe("c193a5e27c4b7d3e9f00123456789abc");
    expect(topic).toHaveLength(32);
    expect(noticeTopic("chat_message", null)).toBe("chat_message");
    expect(noticeTtlSeconds("job_chat_message", {})).toBe(SHORT_TTL_S);
    expect(isEditableType("chat_message")).toBe(false);
    expect(isEditableType("job_chat_message")).toBe(false);
    expect(noticeText("chat_message", { name: "Raju", text: "Gate no. 2" }, "en", en)).toEqual({ title: "New message from Raju", body: "Gate no. 2" });
    expect(noticeText("job_chat_message", { text: "Hello" }, "en", en).title).toBe("New message from your customer");
    expect(noticeText("job_chat_message", { text: "Hello" }, "hi", hi).title).toBe("आपके ग्राहक का नया संदेश");
    // A photo without words (P9-T12); other types keep an empty value as it is.
    expect(noticeText("chat_message", { name: "Raju", text: "" }, "en", en).body).toBe("📷 Photo");
    expect(noticeText("job_chat_message", { text: "" }, "hi", hi).body).toBe("📷 फ़ोटो");
    expect(noticeText("job_chat_message", { text: "Model plate" }, "en", en).body).toBe("Model plate");
    // Hidden by staff (P9-T13): what was written, or that it was a photo, is gone.
    expect(noticeText("chat_message", { name: "Raju", text: "", removed: 1 }, "en", en)).toEqual({ title: "New message from Raju", body: "Message removed by GharCare" });
    expect(noticeText("job_chat_message", { text: "", removed: 1 }, "hi", hi).body).toBe("यह संदेश GharCare ने हटा दिया");
  });

  it("a broadcast's text is its own, in the reader's language", () => {
    expect(noticeText("broadcast_partner", FULL, "hi", hi)).toEqual({ title: FULL.title_hi, body: FULL.body_hi });
    expect(noticeText("broadcast_customer", FULL, "en", en)).toEqual({ title: FULL.title_en, body: FULL.body_en });
  });

  it("a staff-edited template replaces the built-in text in its language only", () => {
    const override = { hi: { title: "{name} निकल पड़े", body: "बुकिंग {code}" } };
    expect(noticeText("journey_started", FULL, "hi", hi, override)).toEqual({ title: "Ravi Kumar निकल पड़े", body: "बुकिंग GC2612-00042" });
    expect(noticeText("journey_started", FULL, "en", en, override).title).toBe("Technician is on the way");
  });

  it("editable types and audiences", () => {
    expect(isEditableType("journey_started")).toBe(true);
    expect(isEditableType("broadcast_customer")).toBe(false);
    expect(isEditableType("broadcast_partner")).toBe(false);
    expect(noticeAudience("journey_started")).toBe("customer");
    expect(noticeAudience("broadcast_partner")).toBe("mechanic");
    expect(noticeAudience("otp_locked")).toBe("admin");
    expect(noticeAudience("refund_processed")).toBe("customer");
  });

  it("topic and tag: the booking, else the type", () => {
    expect(noticeTopic("journey_started", BOOKING)).toBe("0193a5e27c4b7d3e9f00123456789abc");
    expect(noticeTopic("set_offline", null)).toBe("set_offline");
  });
});
