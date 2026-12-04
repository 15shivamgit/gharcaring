import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifySource } from "./source";
import { eventPayload } from "./events";

vi.mock("./track", () => ({ track: vi.fn() }));
const { track } = await import("./track");
const { trackConfirmed, trackServiceViewed, trackStepViewed, trackWizardLeft } = await import("./funnel");

const base = { search: "", referrer: "", host: "gharcare.in", standalone: false };

describe("classifySource (P2-T15)", () => {
  it("utm_source wins, cleaned to a short slug", () => {
    expect(classifySource({ ...base, search: "?utm_source=WhatsApp", referrer: "https://www.google.com/" })).toBe("whatsapp");
    expect(classifySource({ ...base, search: "?utm_source=fb%20ads!" })).toBe("fbads");
    expect(classifySource({ ...base, search: "?utm_source=9876543210" })).toBe("direct"); // digit runs dropped
    expect(classifySource({ ...base, search: `?utm_source=${"a".repeat(80)}` })).toHaveLength(30);
  });

  it("referrer sites map to channel names; own site is internal; none is direct or pwa", () => {
    expect(classifySource({ ...base, referrer: "https://www.google.co.in/search?q=ac+repair" })).toBe("google");
    expect(classifySource({ ...base, referrer: "https://l.facebook.com/" })).toBe("facebook");
    expect(classifySource({ ...base, referrer: "https://wa.me/" })).toBe("whatsapp");
    expect(classifySource({ ...base, referrer: "https://m.youtube.com/watch" })).toBe("youtube");
    expect(classifySource({ ...base, referrer: "https://example.org/blog" })).toBe("other");
    expect(classifySource({ ...base, referrer: "https://gharcare.in/en" })).toBe("internal");
    expect(classifySource({ ...base, referrer: "not a url" })).toBe("direct");
    expect(classifySource(base)).toBe("direct");
    expect(classifySource({ ...base, standalone: true })).toBe("pwa");
  });
});

describe("funnel events (P2-T15)", () => {
  const sent = () => vi.mocked(track).mock.calls.map(([event, props]) => ({ event, props }));

  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState(null, "", "/hi/app/book/ac-repair?utm_source=whatsapp");
    vi.mocked(track).mockClear();
  });
  afterEach(() => sessionStorage.clear());

  it("a confirmed booking: service → steps 1–3 → confirmed, then leaving sends nothing", () => {
    trackServiceViewed("ac-repair");
    trackStepViewed("ac-repair", 1);
    trackStepViewed("ac-repair", 2);
    trackStepViewed("ac-repair", 3, "Begusarai");
    trackConfirmed("ac-repair", "Begusarai", { photos: 1 });
    trackWizardLeft("left");
    const common = { service: "ac-repair", locale: "hi", source: "whatsapp" };
    expect(sent()).toEqual([
      { event: "service_viewed", props: common },
      { event: "booking_step_viewed", props: { ...common, step: 1 } },
      { event: "booking_step_viewed", props: { ...common, step: 2 } },
      { event: "booking_step_viewed", props: { ...common, step: 3, city: "Begusarai" } },
      { event: "booking_confirmed", props: { ...common, step: 3, city: "Begusarai", photos: 1 } },
    ]);
    // Every payload passes the server's allow-list.
    for (const { event, props } of sent()) expect(eventPayload.safeParse({ event, anonId: "0123456789abcdef0123", props }).success).toBe(true);
  });

  it("leaving mid-way sends one abandoned event with the last step (and the city once known)", () => {
    trackStepViewed("ac-repair", 1);
    trackStepViewed("ac-repair", 2);
    trackWizardLeft("left");
    trackWizardLeft("closed"); // already reported
    expect(sent().at(-1)).toEqual({ event: "booking_abandoned", props: { service: "ac-repair", locale: "hi", source: "whatsapp", step: 2, outcome: "left" } });
    expect(sent().filter((e) => e.event === "booking_abandoned")).toHaveLength(1);

    trackStepViewed("fridge-repair", 3, "Begusarai");
    trackStepViewed("fridge-repair", 2); // back a step: the city is kept
    trackWizardLeft("closed");
    expect(sent().at(-1)?.props).toMatchObject({ service: "fridge-repair", step: 2, city: "Begusarai", outcome: "closed" });
  });

  it("the entry source is fixed by the first page of the session", () => {
    trackServiceViewed("ac-repair");
    window.history.replaceState(null, "", "/en/services/ac-repair?utm_source=google");
    trackServiceViewed("ac-repair");
    expect(sent().map((e) => e.props)).toEqual([
      { service: "ac-repair", locale: "hi", source: "whatsapp" },
      { service: "ac-repair", locale: "en", source: "whatsapp" },
    ]);
  });
});
