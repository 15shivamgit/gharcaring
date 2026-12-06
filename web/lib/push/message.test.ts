import { describe, expect, it } from "vitest";
import { CUSTOMER_ICON, FALLBACK_TITLE, PARTNER_ICON, noticeFromPush, pushMessage, sameOriginUrl } from "./message";

// P6-T02: the Declarative Web Push message and what the service worker shows for it.

const O = "https://gharcare.example";

describe("pushMessage", () => {
  it("wraps the notice in the declarative format", () => {
    expect(pushMessage({ title: "T", body: "B", navigate: `${O}/en/app` })).toEqual({ web_push: 8030, notification: { title: "T", body: "B", navigate: `${O}/en/app` } });
  });
});

describe("sameOriginUrl", () => {
  it.each([
    [`${O}/en/app/bookings/1`, `${O}/en/app/bookings/1`],
    ["/hi/partner/jobs", `${O}/hi/partner/jobs`],
    ["https://www.gharcare.example/en/app?x=1#top", `${O}/en/app?x=1#top`],
    ["https://evil.example/x", `${O}/x`],
    ["//evil.example/x", `${O}/x`],
    ["javascript:alert(1)", `${O}/`],
    ["http://[bad", `${O}/`],
    ["", `${O}/`],
    [42, `${O}/`],
    [undefined, `${O}/`],
  ])("%s → %s", (url, expected) => {
    expect(sameOriginUrl(url, O)).toBe(expected);
  });
});

describe("noticeFromPush", () => {
  it("our message: title, body, language, tag (a replacement still alerts), the page to open, the customer icon", () => {
    const shown = noticeFromPush(pushMessage({ title: "Technician is on the way", body: "Ravi · ~12 min", navigate: `${O}/en/app/bookings/b1`, lang: "en", tag: "booking-b1" }), O);
    expect(shown).toEqual({
      title: "Technician is on the way",
      options: { body: "Ravi · ~12 min", icon: CUSTOMER_ICON, lang: "en", tag: "booking-b1", renotify: true, data: { url: `${O}/en/app/bookings/b1` } },
    });
  });

  it.each(["/en/partner", "/hi/partner/jobs/1", "/partner"])("a partner page (%s) gets the partner icon", (path) => {
    expect(noticeFromPush({ notification: { title: "New job nearby", navigate: path } }, O).options.icon).toBe(PARTNER_ICON);
  });

  it("not a partner page: /partnership, /en/become-a-partner", () => {
    expect(noticeFromPush({ notification: { title: "x", navigate: "/en/partnership" } }, O).options.icon).toBe(CUSTOMER_ICON);
    expect(noticeFromPush({ notification: { title: "x", navigate: "/en/become-a-partner" } }, O).options.icon).toBe(CUSTOMER_ICON);
  });

  it("long text is cut; an unknown language and an empty tag are dropped", () => {
    const shown = noticeFromPush({ notification: { title: "t".repeat(200), body: "b".repeat(900), lang: "fr", tag: "", navigate: `${O}/en/app` } }, O);
    expect(shown.title).toHaveLength(120);
    expect(shown.options.body).toHaveLength(500);
    expect(shown.options).not.toHaveProperty("lang");
    expect(shown.options).not.toHaveProperty("tag");
    expect(shown.options).not.toHaveProperty("renotify");
  });

  it.each([null, "text", {}, { notification: null }, { notification: { title: 5, body: "x" } }])("unreadable (%j): a plain GharCare notification to the home page", (data) => {
    expect(noticeFromPush(data, O)).toEqual({ title: FALLBACK_TITLE, options: { body: "", icon: CUSTOMER_ICON, data: { url: `${O}/` } } });
  });
});
