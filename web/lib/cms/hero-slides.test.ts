import { describe, expect, it } from "vitest";
import {
  hiddenLiveSlideIds,
  HERO_SLIDES_SHOWN,
  shownSlides,
  slideProblems,
  slideState,
  slideView,
  type SlideMedia,
  type SlideRow,
} from "./hero-slides";
import type { TokenValues } from "./tokens";

// AC-T18 (09 §7.3): a slide's publish checks, which slides the home page shows, and their page form.

const NOW = new Date("2026-12-13T06:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const values: TokenValues = { tokens: { warranty_days: "30" }, conditions: {}, labels: { warranty_days: "Warranty days" } };
const both = { en: values, hi: values };

const media = new Map<string, SlideMedia>([
  ["d1", { width: 1200, height: 800, altEn: "A technician fixing an AC", altHi: "AC ठीक करता तकनीशियन" }],
  ["m1", { width: 600, height: 800, altEn: "Phone picture", altHi: "" }],
  ["noalt", { width: 10, height: 10, altEn: "Only English", altHi: " " }],
]);

const row = (extra: Partial<SlideRow> = {}): SlideRow => ({
  id: "s1",
  titleEn: "{{warranty_days}}-day warranty",
  titleHi: "{{warranty_days}} दिन की वारंटी",
  subtitleEn: "",
  subtitleHi: "",
  ctaLabelEn: "Book now",
  ctaLabelHi: "अभी बुक करें",
  link: null,
  desktopAssetId: "d1",
  mobileAssetId: null,
  sort: 0,
  startsAt: null,
  endsAt: null,
  isPublished: true,
  updatedAt: at(-60),
  ...extra,
});

describe("slideProblems", () => {
  it("a complete slide has none", () => {
    expect(slideProblems(row({ subtitleEn: "Same day", subtitleHi: "उसी दिन", endsAt: at(60) }), media, both, NOW)).toEqual([]);
  });

  it("names every missing or broken field", () => {
    const problems = slideProblems(
      row({
        titleEn: " ",
        ctaLabelHi: "",
        subtitleEn: "Only English",
        titleHi: "{{nope}} [OWNER: price]",
        ctaLabelEn: "[OWNER: label]",
        desktopAssetId: null,
        startsAt: at(120),
        endsAt: at(60),
      }),
      media,
      both,
      NOW,
    );
    expect(problems).toEqual(["titleEn", "ctaHi", "subtitle", "placeholdersEn", "tokensHi", "placeholdersHi", "desktopImage", "window"]);
  });

  it("an image without both alt texts, an unknown image, an end in the past", () => {
    expect(slideProblems(row({ desktopAssetId: "noalt" }), media, both, NOW)).toEqual(["desktopAlt"]);
    expect(slideProblems(row({ desktopAssetId: "gone" }), media, both, NOW)).toEqual(["desktopImage"]);
    expect(slideProblems(row({ endsAt: NOW }), media, both, NOW)).toEqual(["window"]);
  });
});

describe("shownSlides / hiddenLiveSlideIds", () => {
  const rows = [
    row({ id: "late", sort: 5 }),
    row({ id: "first", sort: 0 }),
    row({ id: "draft", sort: 1, isPublished: false }),
    row({ id: "soon", sort: 2, startsAt: at(30) }),
    row({ id: "ended", sort: 3, endsAt: at(-1) }),
    row({ id: "b", sort: 6 }),
    row({ id: "c", sort: 7 }),
    row({ id: "d", sort: 8 }),
  ];

  it("live ones in list order, four at most; the rest are 'not shown'", () => {
    expect(HERO_SLIDES_SHOWN).toBe(4);
    expect(shownSlides(rows, NOW).map((s) => s.id)).toEqual(["first", "late", "b", "c"]);
    expect([...hiddenLiveSlideIds(rows, NOW)]).toEqual(["d"]);
    expect(slideState(rows[3]!, NOW)).toBe("scheduled");
  });

  it("Draft Mode adds drafts and scheduled ones, never ended ones", () => {
    expect(shownSlides(rows, NOW, { drafts: true }).map((s) => s.id)).toEqual(["first", "draft", "soon", "late"]);
  });
});

describe("slideView", () => {
  it("fills tokens and picks the language's texts and alt", () => {
    expect(slideView(row({ subtitleEn: "Same day", subtitleHi: "उसी दिन" }), media, values, "en")).toEqual({
      id: "s1",
      title: "30-day warranty",
      subtitle: "Same day",
      cta: "Book now",
      href: "/en#services",
      external: false,
      desktop: { id: "d1", width: 1200, height: 800, alt: "A technician fixing an AC" },
      mobile: null,
    });
    const hi = slideView(row({ mobileAssetId: "m1", link: "/services/ac-repair" }), media, values, "hi");
    expect(hi).toMatchObject({ title: "30 दिन की वारंटी", cta: "अभी बुक करें", href: "/hi/services/ac-repair", external: false });
    expect(hi?.desktop.alt).toBe("AC ठीक करता तकनीशियन");
    // No Hindi alt on the phone picture: the English one.
    expect(hi?.mobile).toEqual({ id: "m1", width: 600, height: 800, alt: "Phone picture" });
  });

  it("an outside link opens as external; no desktop image means no slide", () => {
    expect(slideView(row({ link: "https://example.org/x" }), media, values, "en")).toMatchObject({ href: "https://example.org/x", external: true });
    expect(slideView(row({ desktopAssetId: null }), media, values, "en")).toBeNull();
    expect(slideView(row({ desktopAssetId: "gone", mobileAssetId: "gone" }), media, values, "en")).toBeNull();
    expect(slideView(row({ mobileAssetId: "gone" }), media, values, "en")?.mobile).toBeNull();
  });
});
