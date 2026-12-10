import { describe, expect, it } from "vitest";
import { blockTag, CMS_SETTINGS_TAG, isBlockPage, isBlockType, isPageSlug, pageTag } from "./tags";
import { localize } from "./localize";
import { previewPath } from "./preview";
import { sameJson, stableJson } from "./json";

// AC-T09 (09 §7.3): cache tags, page keys, languages, preview paths, draft-vs-live comparison.

describe("tags and keys", () => {
  it("one tag per page of blocks, per content page, and for the settings", () => {
    expect(blockTag("home")).toBe("cms:home");
    expect(blockTag("service:ac-repair")).toBe("cms:service:ac-repair");
    expect(pageTag("privacy")).toBe("cms:page:privacy");
    expect(CMS_SETTINGS_TAG).toBe("cms:settings");
  });

  it("block pages are home or service:<slug>", () => {
    expect(isBlockPage("home")).toBe(true);
    expect(isBlockPage("service:ac-repair")).toBe(true);
    for (const bad of ["Home", "service:", "service:AC", "about", "service:a--b", "x".repeat(81), 3, null]) expect(isBlockPage(bad)).toBe(false);
    expect(isBlockPage(`service:${"a".repeat(80)}`)).toBe(false);
  });

  it("block types and page slugs", () => {
    expect(isBlockType("how_it_works")).toBe(true);
    for (const bad of ["Hero", "1hero", "hero-x", "", "h".repeat(41), undefined]) expect(isBlockType(bad)).toBe(false);
    expect(isPageSlug("terms-of-use")).toBe(true);
    for (const bad of ["Terms", "-x", "x-", "a b", "a".repeat(81), {}]) expect(isPageSlug(bad)).toBe(false);
  });
});

describe("localize", () => {
  const data = {
    titleEn: "AC repair",
    titleHi: "एसी रिपेयर",
    subtitleEn: "Fast",
    subtitleHi: "  ",
    imageId: "abc",
    items: [{ labelEn: "One", labelHi: "एक" }, "plain", 3],
    nested: { noteEn: "Only English" },
    onlyHiHi: "सिर्फ़ हिंदी",
    count: 2,
    nothing: null,
  };

  it("English: the En value under the plain key; other keys stay", () => {
    expect(localize(data, "en")).toEqual({
      title: "AC repair",
      subtitle: "Fast",
      imageId: "abc",
      items: [{ label: "One" }, "plain", 3],
      nested: { note: "Only English" },
      onlyHi: "सिर्फ़ हिंदी",
      count: 2,
      nothing: null,
    });
  });

  it("Hindi: the Hi value, English when Hindi is empty", () => {
    expect(localize(data, "hi")).toMatchObject({ title: "एसी रिपेयर", subtitle: "Fast", items: [{ label: "एक" }, "plain", 3], nested: { note: "Only English" } });
  });

  it("a language pair wins over a plain key of the same name", () => {
    expect(localize({ title: "old", titleEn: "new" }, "en")).toEqual({ title: "new" });
    expect(localize("text", "hi")).toBe("text");
  });
});

describe("previewPath", () => {
  it("internal paths with a locale only", () => {
    for (const ok of ["/en", "/hi", "/en/services/ac-repair", "/hi/track?code=GC-1234&x=1", "/en/"]) expect(previewPath(ok)).toBe(ok);
    for (const bad of ["/", "/fr/x", "en/x", "https://evil.test", "//evil.test/en", "/en//evil.test", "/en\\x", "/en/x#y", "/english", `/en/${"a".repeat(300)}`, null, 5]) {
      expect(previewPath(bad)).toBeNull();
    }
  });
});

describe("stableJson", () => {
  it("ignores key order and undefined, keeps arrays in order", () => {
    expect(stableJson({ b: 1, a: [2, { d: true, c: null }], u: undefined })).toBe('{"a":[2,{"c":null,"d":true}],"b":1}');
    expect(sameJson({ x: 1, y: "z" }, { y: "z", x: 1 })).toBe(true);
    expect(sameJson({ x: 1 }, { x: 2 })).toBe(false);
    expect(sameJson({ k: 1, k2: 2 }, { k2: 2, k: 1 })).toBe(true);
    expect(stableJson(undefined)).toBe("null");
    expect(sameJson({ a: 1 }, null)).toBe(false);
  });
});
