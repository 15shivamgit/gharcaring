import { describe, expect, it } from "vitest";
import {
  areaLines,
  areasFor,
  cityCellState,
  cityOf,
  cityPagePath,
  cityPageProblems,
  CITY_INTRO_MAX,
  CITY_INTRO_MIN,
  EMPTY_AREAS,
  EMPTY_SEO,
  introKey,
  isCityKey,
  pick,
  type CityPageContent,
} from "./city-pages";

/** A text of exactly `length` characters, no edge spaces. */
const intro = (word: string, length = CITY_INTRO_MIN) => `${word} ${"x".repeat(length)}`.slice(0, length);
const page = (over: Partial<CityPageContent> = {}): CityPageContent => ({ introEn: intro("Begusarai"), introHi: intro("बेगूसराय"), areas: EMPTY_AREAS, seo: EMPTY_SEO, ...over });

describe("city keys and paths (P8-T07)", () => {
  it("knows the six cities only", () => {
    expect(isCityKey("begusarai")).toBe(true);
    for (const bad of ["Begusarai", "gaya", "", 3, null]) expect(isCityKey(bad)).toBe(false);
    expect(cityOf("patna")?.hi).toBe("पटना");
    expect(cityOf("gaya")).toBeNull();
    expect(cityPagePath("begusarai", "ac-repair")).toBe("/begusarai/ac-repair");
  });
});

describe("the publish check", () => {
  it("passes a page with both intros of the right length", () => {
    expect(cityPageProblems(page(), [])).toEqual([]);
    expect(cityPageProblems(page({ introEn: intro("a", CITY_INTRO_MAX) }), [])).toEqual([]);
  });

  it("names missing, short or long intros", () => {
    expect(cityPageProblems(page({ introEn: "", introHi: "  " }), [])).toEqual(["introEn", "introHi"]);
    expect(cityPageProblems(page({ introEn: intro("a", CITY_INTRO_MIN - 1) }), [])).toEqual(["introEn"]);
    expect(cityPageProblems(page({ introHi: intro("a", CITY_INTRO_MAX + 1) }), [])).toEqual(["introHi"]);
  });

  it("refuses an intro another published page already has (spaces and case don't count)", () => {
    const mine = page();
    const other = { introEn: `  ${mine.introEn.toUpperCase().replace(" ", "   ")} `, introHi: intro("पटना") };
    expect(cityPageProblems(mine, [other])).toEqual(["introEn:duplicate"]);
    expect(cityPageProblems(mine, [{ introEn: "x", introHi: mine.introHi }])).toEqual(["introHi:duplicate"]);
  });

  it("wants each SEO pair in both languages or neither", () => {
    expect(cityPageProblems(page({ seo: { ...EMPTY_SEO, titleEn: "AC repair in Begusarai" } }), [])).toEqual(["seoTitle"]);
    expect(cityPageProblems(page({ seo: { ...EMPTY_SEO, descriptionHi: "विवरण" } }), [])).toEqual(["seoDescription"]);
    expect(cityPageProblems(page({ seo: { titleEn: "a", titleHi: "b", descriptionEn: "c", descriptionHi: "d" } }), [])).toEqual([]);
  });
});

describe("texts in one language", () => {
  it("areas: Hindi falls back to the English list when empty", () => {
    expect(areasFor({ en: ["Vishnupur"], hi: ["विष्णुपुर"] }, "hi")).toEqual(["विष्णुपुर"]);
    expect(areasFor({ en: ["Vishnupur"], hi: [] }, "hi")).toEqual(["Vishnupur"]);
    expect(areasFor({ en: ["Vishnupur"], hi: ["विष्णुपुर"] }, "en")).toEqual(["Vishnupur"]);
  });

  it("pick: Hindi falls back to English; empty = the default", () => {
    expect(pick(" A ", "B", "hi")).toBe("B");
    expect(pick("A", " ", "hi")).toBe("A");
    expect(pick(" A ", "B", "en")).toBe("A");
    expect(pick("", "", "hi")).toBe("");
  });

  it("area lines: trimmed, spaces folded, blanks and repeats left out", () => {
    expect(areaLines(" Vishnupur \r\n\nLohiya   Nagar\nvishnupur\n")).toEqual(["Vishnupur", "Lohiya Nagar"]);
    expect(introKey("  Hello   World ")).toBe("hello world");
  });

  it("grid cells", () => {
    expect(cityCellState(undefined)).toBe("empty");
    expect(cityCellState({ isPublished: false })).toBe("draft");
    expect(cityCellState({ isPublished: true })).toBe("published");
  });
});
