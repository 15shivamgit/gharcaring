import { describe, expect, it } from "vitest";
import { EMPTY_SERVICE_SEO, seoTexts, serviceSeoOf, serviceSeoProblems, servicePage, SERVICE_SEO_BLOCK } from "./service-seo";

describe("service-page SEO (P8-T07)", () => {
  it("lives in the seo block of service:<slug>", () => {
    expect(servicePage("ac-repair")).toBe("service:ac-repair");
    expect(SERVICE_SEO_BLOCK).toBe("seo");
  });

  it("each pair in both languages or neither", () => {
    expect(serviceSeoProblems(EMPTY_SERVICE_SEO)).toEqual([]);
    expect(serviceSeoProblems({ ...EMPTY_SERVICE_SEO, titleHi: "एसी" })).toEqual(["title"]);
    expect(serviceSeoProblems({ ...EMPTY_SERVICE_SEO, descriptionEn: "Fix" })).toEqual(["description"]);
  });

  it("reads a stored block whatever is in it", () => {
    expect(serviceSeoOf(undefined)).toEqual(EMPTY_SERVICE_SEO);
    expect(serviceSeoOf({ titleEn: "AC", titleHi: 3, imageId: "img" })).toEqual({ ...EMPTY_SERVICE_SEO, titleEn: "AC", imageId: "img" });
  });

  it("texts in one language", () => {
    const seo = { titleEn: "AC repair", titleHi: "", descriptionEn: "Fix", descriptionHi: "ठीक" };
    expect(seoTexts(seo, "hi")).toEqual({ title: "AC repair", description: "ठीक" });
    expect(seoTexts(seo, "en")).toEqual({ title: "AC repair", description: "Fix" });
  });
});
