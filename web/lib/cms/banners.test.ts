import { describe, expect, it } from "vitest";
import {
  audienceOf,
  BANNER_CACHE_MAX,
  BANNER_CACHE_MIN,
  bannerHref,
  bannerProblems,
  bannerState,
  bannerText,
  bannerView,
  forCity,
  isBannerLink,
  istInputToIso,
  istInputValue,
  liveBanners,
  placeHasCities,
  secondsToNextEdge,
  type BannerRow,
  type BannerView,
} from "./banners";
import type { TokenValues } from "./tokens";

// AC-T13 (09 §7.3): who sees a placement, a banner's state at a time, the publish checks, the
// links, the order, and how long the public cache may keep a placement's list.

const NOW = new Date("2026-12-13T06:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const values: TokenValues = { tokens: { warranty_days: "30", support_email: "help@gharcare.in" }, conditions: {}, labels: { warranty_days: "Warranty days" } };
const both = { en: values, hi: values };

const row = (extra: Partial<BannerRow> = {}): BannerRow => ({
  id: "b1",
  placement: "app_home",
  messageEn: "Winter offer: {{warranty_days}}-day warranty",
  messageHi: "सर्दी ऑफ़र",
  link: null,
  style: "offer",
  cities: [],
  startsAt: null,
  endsAt: null,
  priority: 5,
  isPublished: true,
  updatedAt: at(-60),
  ...extra,
});

describe("placements", () => {
  it("decide the audience; only signed-in places can be limited to cities", () => {
    expect(audienceOf("site_top")).toBe("all");
    expect(audienceOf("app_home")).toBe("customers");
    expect(audienceOf("booking_flow")).toBe("customers");
    expect(audienceOf("partner_home")).toBe("partners");
    expect(placeHasCities("site_top")).toBe(false);
    expect(placeHasCities("partner_home")).toBe(true);
  });
});

describe("bannerState", () => {
  it("draft, scheduled, live and ended", () => {
    expect(bannerState(row({ isPublished: false }), NOW)).toBe("draft");
    expect(bannerState(row({ startsAt: at(1) }), NOW)).toBe("scheduled");
    expect(bannerState(row({ startsAt: NOW, endsAt: at(1) }), NOW)).toBe("live");
    expect(bannerState(row(), NOW)).toBe("live");
    expect(bannerState(row({ endsAt: NOW }), NOW)).toBe("ended");
    expect(bannerState(row({ startsAt: at(5), endsAt: at(-5) }), NOW)).toBe("ended");
  });
});

describe("links", () => {
  it("a page on this site or an https address", () => {
    for (const ok of ["/", "/services/geyser-repair", "/faq#fees", "https://example.org/offer"]) expect(isBannerLink(ok)).toBe(true);
    for (const bad of ["//evil.example", "/a\\b", "/a b", "http://example.org", "https://localhost", "javascript:alert(1)", "services", `/${"x".repeat(300)}`]) expect(isBannerLink(bad)).toBe(false);
  });

  it("site pages get the visitor's language; others open outside", () => {
    expect(bannerHref(null, "en")).toBeNull();
    expect(bannerHref("/", "hi")).toEqual({ href: "/hi", external: false });
    expect(bannerHref("/services/geyser-repair", "hi")).toEqual({ href: "/hi/services/geyser-repair", external: false });
    expect(bannerHref("https://example.org/x", "en")).toEqual({ href: "https://example.org/x", external: true });
  });
});

describe("bannerProblems", () => {
  const ok = { messageEn: "Offer {{warranty_days}}", messageHi: "ऑफ़र", startsAt: null, endsAt: at(60) };

  it("nothing for a complete banner", () => {
    expect(bannerProblems(ok, both, NOW)).toEqual([]);
    expect(bannerProblems({ ...ok, endsAt: null }, both, NOW)).toEqual([]);
  });

  it("names the missing messages, tokens, placeholders and a window that can't show", () => {
    expect(bannerProblems({ ...ok, messageEn: " ", messageHi: "" }, both, NOW)).toEqual(["messageEn", "messageHi"]);
    expect(bannerProblems({ ...ok, messageEn: "{{nope}}", messageHi: "[OWNER: फ़ोन]" }, both, NOW)).toEqual(["tokensEn", "placeholdersHi"]);
    expect(bannerProblems({ ...ok, endsAt: NOW }, both, NOW)).toEqual(["window"]);
    expect(bannerProblems({ ...ok, startsAt: at(120), endsAt: at(60) }, both, NOW)).toEqual(["window"]);
  });
});

describe("liveBanners and the cache", () => {
  it("only live ones, best first: priority, latest start, latest change", () => {
    const rows = [
      row({ id: "low", priority: 2 }),
      row({ id: "old-start", priority: 7, startsAt: at(-120) }),
      row({ id: "new-start", priority: 7, startsAt: at(-10) }),
      row({ id: "no-start-old", priority: 7, updatedAt: at(-90) }),
      row({ id: "no-start-new", priority: 7, updatedAt: at(-5), startsAt: null }),
      row({ id: "later", priority: 9, startsAt: at(10) }),
      row({ id: "ended", priority: 9, endsAt: at(-1) }),
      row({ id: "draft", priority: 9, isPublished: false }),
    ];
    expect(liveBanners(rows, NOW).map((r) => r.id)).toEqual(["new-start", "old-start", "no-start-new", "no-start-old", "low"]);
  });

  it("the list lives until the next start or end of a published banner (1 min – 1 h)", () => {
    expect(secondsToNextEdge([], NOW)).toBe(BANNER_CACHE_MAX);
    expect(secondsToNextEdge([row({ startsAt: at(-5), endsAt: at(-1) })], NOW)).toBe(BANNER_CACHE_MAX);
    expect(secondsToNextEdge([row({ startsAt: at(10) }), row({ endsAt: at(20) })], NOW)).toBe(600);
    expect(secondsToNextEdge([row({ endsAt: new Date(NOW.getTime() + 5_500) })], NOW)).toBe(BANNER_CACHE_MIN);
    expect(secondsToNextEdge([row({ startsAt: at(600) })], NOW)).toBe(BANNER_CACHE_MAX);
    expect(secondsToNextEdge([row({ isPublished: false, startsAt: at(2) })], NOW)).toBe(BANNER_CACHE_MAX);
  });
});

describe("views", () => {
  it("one language with tokens filled, the link for that language, a key that changes with the banner", () => {
    const view = bannerView(row({ link: "/services/geyser-repair" }), values, "en");
    expect(view).toEqual({
      id: "b1",
      key: `b1:${at(-60).getTime()}`,
      placement: "app_home",
      style: "offer",
      message: "Winter offer: 30-day warranty",
      href: "/en/services/geyser-repair",
      external: false,
      cities: [],
    });
    expect(bannerView(row({ link: "https://example.org" }), values, "hi")).toMatchObject({ message: "सर्दी ऑफ़र", href: "https://example.org", external: true });
  });

  it("plain text: token values unescaped, Markdown marks dropped, one line", () => {
    expect(bannerText("Mail {{support_email}} — **today**\nonly", values)).toBe("Mail help@gharcare.in — today only");
  });

  it("a visitor gets the all-city banners and their city's, at most three", () => {
    const v = (id: string, cities: string[]): BannerView => ({ ...bannerView(row({ id }), values, "en"), cities });
    const list = [v("patna", ["patna"]), v("all", []), v("bgs", ["begusarai", "patna"])];
    expect(forCity(list, "begusarai").map((b) => b.id)).toEqual(["all", "bgs"]);
    expect(forCity(list, null).map((b) => b.id)).toEqual(["all"]);
    expect(forCity([...list, v("a2", []), v("a3", [])], "patna").map((b) => b.id)).toEqual(["patna", "all", "bgs"]);
  });
});

describe("India time inputs", () => {
  it("round-trip a stored time through the datetime-local value", () => {
    expect(istInputValue(null)).toBe("");
    expect(istInputValue("2026-12-01T03:30:00.000Z")).toBe("2026-12-01T09:00");
    expect(istInputToIso("2026-12-01T09:00")).toBe("2026-12-01T09:00:00+05:30");
    expect(new Date(istInputToIso("2026-12-01T09:00")!).toISOString()).toBe("2026-12-01T03:30:00.000Z");
    expect(istInputToIso("")).toBeNull();
    expect(istInputToIso("2026-12-01")).toBeNull();
  });
});
