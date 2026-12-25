import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { BOOKING_VARIABLES, SAMPLE_PARAMS, allowedVariables, placeholders, previewText, unknownVariables, usedVariables } from "./templates";

// AC-T08 (09 §6.6): template variables and the preview.

describe("template variables", () => {
  it("finds {placeholders} once each, in order", () => {
    expect(placeholders("{name} · {code} · {name} · {not a var} · {}")).toEqual(["name", "code"]);
    expect(placeholders("plain")).toEqual([]);
  });

  it("a booking notification may use its default's variables and the booking's own", () => {
    const journey = allowedVariables("journey_started", en.notifications, hi.notifications);
    expect(journey[0]).toBe("name");
    expect(journey).toEqual(expect.arrayContaining([...BOOKING_VARIABLES]));
    expect(journey).not.toContain("distance");
    expect(allowedVariables("offer_sent", en.notifications, hi.notifications)).toEqual(expect.arrayContaining(["service", "distance", "when", "seconds", "code"]));
  });

  it("other notifications only their own", () => {
    expect(allowedVariables("set_offline", en.notifications, hi.notifications)).toEqual([]);
    expect(allowedVariables("quality_warning", en.notifications, hi.notifications)).toEqual(["reason"]);
    expect(allowedVariables("dispatch_paused", en.notifications, hi.notifications)).toEqual(["until"]);
    // P9-T10: care plan reminders have no booking.
    expect(allowedVariables("plan_ending", en.notifications, hi.notifications).sort()).toEqual(["ends", "left", "plan", "visits"]);
    expect(allowedVariables("plan_visit_due", en.notifications, hi.notifications)).not.toContain("code");
  });

  it("names unknown variables once, and lists the used ones", () => {
    const draft = { titleEn: "{name} {foo}", titleHi: "{foo}", bodyEn: "{code}", bodyHi: "{bar} {name}" };
    expect(unknownVariables(draft, ["name", "code"])).toEqual(["foo", "bar"]);
    expect(unknownVariables(draft, ["name", "code", "foo", "bar"])).toEqual([]);
    expect(usedVariables(draft)).toEqual(["name", "foo", "code", "bar"]);
  });
});

describe("preview", () => {
  const draft = { titleEn: "{name} is coming", titleHi: "{name} आ रहे हैं", bodyEn: "{service}, {when}, {amount}", bodyHi: "{service}, {when}" };

  it("fills the sample values in each language", () => {
    expect(previewText("journey_started", draft, "en", en)).toEqual({ title: "Suresh Paswan is coming", body: "AC Repair, Sat, 12 Dec, 12 – 3 PM, ₹1,250" });
    const inHindi = previewText("journey_started", draft, "hi", hi);
    expect(inHindi.title).toBe("Suresh Paswan आ रहे हैं");
    expect(inHindi.body).toContain(SAMPLE_PARAMS.service_hi);
  });

  it("a plan reminder's preview has a plan, visits and an end day (P9-T10)", () => {
    const plan = { titleEn: en.notifications.plan_ending.title, titleHi: hi.notifications.plan_ending.title, bodyEn: en.notifications.plan_visit_due.body, bodyHi: hi.notifications.plan_visit_due.body };
    expect(previewText("plan_ending", plan, "en", en)).toEqual({ title: "AC Care ends on 24 Dec 2027", body: "Your AC Care plan has 1 of 2 visits left, with no visit fee. Book the next one in the app." });
    expect(previewText("plan_ending", plan, "hi", hi).title).toBe("एसी केयर 24 दिस॰ 2027 को ख़त्म होगा");
  });
});
