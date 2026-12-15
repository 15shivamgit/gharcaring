import { describe, expect, it } from "vitest";
import type { TokenValues } from "./tokens";
import { audienceHasCities, livePopup, popupAllowed, popupForCity, popupProblems, popupView, windowsOverlap, type PopupRow } from "./popups";

// AC-T22 (09 §7.12 "How AC-T22 builds it"): where popups may show, publish checks, the page's view.

const NOW = new Date("2026-12-15T06:00:00.000Z");
const at = (iso: string) => new Date(iso);
const values: TokenValues = { tokens: { warranty_days: "30", grievance_name: null }, conditions: {}, labels: { warranty_days: "Warranty", grievance_name: "Officer" } };
const both = { en: values, hi: values };
const media = new Map([
  ["11111111-1111-4111-8111-111111111111", { width: 800, height: 400, altEn: "A geyser", altHi: "गीज़र" }],
  ["22222222-2222-4222-8222-222222222222", { width: 800, height: 400, altEn: "No Hindi", altHi: " " }],
]);

const row = (over: Partial<PopupRow> = {}): PopupRow => ({
  id: "p1",
  audience: "visitors",
  cities: [],
  titleEn: "Winter offer",
  titleHi: "सर्दी ऑफ़र",
  bodyEn: "{{warranty_days}}-day warranty",
  bodyHi: "{{warranty_days}} दिन की वारंटी",
  imageAssetId: null,
  ctaLabelEn: "Book",
  ctaLabelHi: "बुक करें",
  link: "/services/geyser-repair",
  trigger: "delay",
  startsAt: null,
  endsAt: null,
  isPublished: true,
  updatedAt: at("2026-12-14T00:00:00.000Z"),
  ...over,
});

describe("popupAllowed", () => {
  it("visitors: the website's pages, never sign-in, apps, admin or tracking", () => {
    for (const path of ["/en", "/hi/", "/en/services/ac-repair", "/en/faq", "/hi/about", "/"]) expect(popupAllowed("visitors", path)).toBe(true);
    for (const path of ["/en/login", "/en/login/verify", "/en/app", "/en/app/book/ac-repair", "/hi/partner", "/en/partner/jobs/1", "/en/admin", "/en/track", "/en/track/ABC", "/en/offline", "/en/dev/ui"])
      expect(popupAllowed("visitors", path)).toBe(false);
  });

  it("customers: only the app's home", () => {
    expect(popupAllowed("customers", "/en/app")).toBe(true);
    expect(popupAllowed("customers", "/hi/app/")).toBe(true);
    for (const path of ["/en/app/book/ac-repair", "/en/app/bookings/1", "/en/app/bookings/1/pay", "/en", "/en/partner"]) expect(popupAllowed("customers", path)).toBe(false);
    expect(audienceHasCities("customers")).toBe(true);
    expect(audienceHasCities("visitors")).toBe(false);
  });
});

describe("windowsOverlap", () => {
  it("empty start / end are open", () => {
    expect(windowsOverlap({ startsAt: null, endsAt: null }, { startsAt: at("2027-01-01T00:00:00Z"), endsAt: null })).toBe(true);
    expect(windowsOverlap({ startsAt: NOW, endsAt: at("2026-12-20T00:00:00Z") }, { startsAt: at("2026-12-20T00:00:00Z"), endsAt: null })).toBe(false);
    expect(windowsOverlap({ startsAt: at("2026-12-21T00:00:00Z"), endsAt: null }, { startsAt: null, endsAt: at("2026-12-20T00:00:00Z") })).toBe(false);
  });
});

describe("popupProblems", () => {
  it("a complete popup passes", () => {
    expect(popupProblems(row({ imageAssetId: "11111111-1111-4111-8111-111111111111" }), [], media, both, NOW)).toEqual([]);
  });

  it("missing texts, a link without a label (or the other way), tokens, placeholders, alt text, window", () => {
    const c = row({ titleHi: "", bodyEn: "", ctaLabelHi: "", bodyHi: "{{nope}}", titleEn: "Ask {{grievance_name}}", imageAssetId: "22222222-2222-4222-8222-222222222222", endsAt: at("2026-12-01T00:00:00Z") });
    expect(popupProblems(c, [], media, both, NOW)).toEqual(["bodyEn", "titleHi", "ctaHi", "placeholdersEn", "tokensHi", "imageAlt", "window"]);
    expect(popupProblems(row({ link: null }), [], media, both, NOW)).toEqual(["ctaEn", "ctaHi"]);
    expect(popupProblems(row({ imageAssetId: "33333333-3333-4333-8333-333333333333" }), [], media, both, NOW)).toEqual(["imageAlt"]);
    expect(popupProblems(row({ startsAt: at("2026-12-20T00:00:00Z"), endsAt: at("2026-12-19T00:00:00Z") }), [], media, both, NOW)).toEqual(["window"]);
  });

  it("one live per audience: another published, not ended popup of the same audience in the same window", () => {
    const others = [
      row({ id: "live" }),
      row({ id: "ended", endsAt: at("2026-12-10T00:00:00Z") }),
      row({ id: "draft", isPublished: false }),
      row({ id: "cust", audience: "customers" }),
    ];
    expect(popupProblems(row({ id: "p9" }), others, media, both, NOW)).toEqual(["overlap"]);
    expect(popupProblems(row({ id: "live" }), others, media, both, NOW)).toEqual([]); // itself
    const later = [row({ id: "jan", startsAt: at("2027-01-01T00:00:00Z"), endsAt: at("2027-01-10T00:00:00Z") })];
    expect(popupProblems(row({ id: "dec", endsAt: at("2026-12-31T00:00:00Z") }), later, media, both, NOW)).toEqual([]);
    expect(popupProblems(row({ id: "open" }), later, media, both, NOW)).toEqual(["overlap"]);
  });
});

describe("livePopup / popupView / popupForCity", () => {
  it("the live one: the latest start, then the latest change", () => {
    const rows = [
      row({ id: "a", startsAt: at("2026-12-01T00:00:00Z") }),
      row({ id: "b", startsAt: at("2026-12-10T00:00:00Z") }),
      row({ id: "c", startsAt: at("2026-12-10T00:00:00Z"), updatedAt: at("2026-12-15T00:00:00Z") }),
      row({ id: "d", startsAt: null }),
      row({ id: "later", startsAt: at("2027-01-01T00:00:00Z") }),
    ];
    expect(livePopup(rows, NOW)?.id).toBe("c");
    expect(livePopup([row({ id: "x", isPublished: false })], NOW)).toBeNull();
    const open = [row({ id: "n1", startsAt: null }), row({ id: "n2", startsAt: null, updatedAt: at("2026-12-15T00:00:00Z") })];
    expect(livePopup(open, NOW)?.id).toBe("n2");
    expect(livePopup([...open].reverse(), NOW)?.id).toBe("n2");
  });

  it("one language, tokens filled, picture with its alt, the button only with a link and label", () => {
    const view = popupView(row({ imageAssetId: "11111111-1111-4111-8111-111111111111", audience: "customers", cities: ["patna"] }), media, values, "hi");
    expect(view).toEqual({
      id: "p1",
      audience: "customers",
      cities: ["patna"],
      trigger: "delay",
      title: "सर्दी ऑफ़र",
      body: "30 दिन की वारंटी",
      image: { src: "/api/files/11111111-1111-4111-8111-111111111111", width: 800, height: 400, alt: "गीज़र" },
      cta: { label: "बुक करें", href: "/hi/services/geyser-repair", external: false },
    });
    const en = popupView(row({ imageAssetId: "33333333-3333-4333-8333-333333333333", link: "https://example.com" }), media, values, "en");
    expect(en.image).toBeNull();
    expect(en.cta).toEqual({ label: "Book", href: "https://example.com", external: true });
    expect(en.image === null && popupView(row({ imageAssetId: "11111111-1111-4111-8111-111111111111" }), media, values, "en").image?.alt).toBe("A geyser");
    expect(popupView(row({ link: null }), media, values, "en").cta).toBeNull();
    expect(popupView(row({ ctaLabelEn: "" }), media, values, "en").cta).toBeNull();
  });

  it("customers: all-city popups, or one for their city", () => {
    const view = popupView(row({ cities: ["patna"] }), media, values, "en");
    expect(popupForCity(view, "patna")).toBe(view);
    expect(popupForCity(view, "begusarai")).toBeNull();
    expect(popupForCity(view, null)).toBeNull();
    const all = popupView(row(), media, values, "en");
    expect(popupForCity(all, null)).toBe(all);
    expect(popupForCity(null, "patna")).toBeNull();
  });
});
