import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { buildHome, HOME_SECTIONS, homeDefaults, missingLanguages, sectionDef, sectionSchema, withDefaults, type HomeBlock } from "./home";

// AC-T10 (09 §7.3): home page sections — shapes, publish check, code defaults and the public merge.

const defaults = homeDefaults(en, hi);
const def = (type: string) => sectionDef(type)!;

describe("sections and their shapes", () => {
  it("knows the nine sections; anything else is unknown", () => {
    expect(HOME_SECTIONS.map((d) => d.type)).toEqual(["hero", "trust_badges", "featured_services", "how_it_works", "cities", "testimonials", "faq_preview", "partner_cta", "install_cta"]);
    expect(sectionDef("reviews_wall")).toBeNull();
  });

  it("every default passes its own draft rule", () => {
    for (const d of HOME_SECTIONS) expect(sectionSchema(d).safeParse(defaults[d.type]).success).toBe(true);
  });

  it("refuses unknown keys, long texts, bad icons, bad image ids and wrong list sizes", () => {
    const hero = sectionSchema(def("hero"));
    expect(hero.safeParse({ ...defaults.hero, extra: 1 }).success).toBe(false);
    expect(hero.safeParse({ ...defaults.hero, titleEn: "x".repeat(61) }).success).toBe(false);
    expect(hero.safeParse({ ...defaults.hero, imageId: "../x" }).success).toBe(false);
    expect(hero.safeParse({ ...defaults.hero, imageId: "0193a5b2-7c1d-7e00-8000-000000000001" }).success).toBe(true);
    const badges = sectionSchema(def("trust_badges"));
    const item = { icon: "star", labelEn: "A", labelHi: "अ" };
    expect(badges.safeParse({ items: [item] }).success).toBe(true);
    expect(badges.safeParse({ items: [] }).success).toBe(false);
    expect(badges.safeParse({ items: [item, item, item, item, item] }).success).toBe(false);
    expect(badges.safeParse({ items: [{ ...item, icon: "rocket" }] }).success).toBe(false);
    expect(sectionSchema(def("how_it_works")).safeParse({ ...defaults.how_it_works, steps: [] }).success).toBe(false);
  });
});

describe("missingLanguages", () => {
  it("one language without the other, in texts and list items; both empty is fine", () => {
    expect(missingLanguages(def("hero"), defaults.hero)).toEqual([]);
    expect(missingLanguages(def("hero"), { ...defaults.hero, titleHi: " ", bodyEn: "", bodyHi: "", accentEn: "" })).toEqual(["title", "accent"]);
    const steps = (defaults.how_it_works.steps as Record<string, string>[]).map((s, i) => (i === 2 ? { ...s, bodyHi: "" } : s));
    expect(missingLanguages(def("how_it_works"), { ...defaults.how_it_works, steps })).toEqual(["steps.2.body"]);
    expect(missingLanguages(def("trust_badges"), {})).toEqual([]);
  });
});

describe("defaults and the public merge", () => {
  it("defaults are today's texts in both languages", () => {
    expect(defaults.hero).toMatchObject({ titleEn: en.home.heroTitle, titleHi: hi.home.heroTitle, ctaEn: en.common.bookService, imageId: "" });
    expect(defaults.install_cta).toMatchObject({ titleEn: en.install.title, ctaHi: hi.home.installCta });
    expect((defaults.trust_badges.items as unknown[]).length).toBe(4);
  });

  it("empty pairs and list items take the default; a missing list takes the default list", () => {
    const hero = withDefaults(def("hero"), { ...defaults.hero, titleEn: "", titleHi: "", bodyEn: "New", bodyHi: "नया" }, defaults.hero);
    expect(hero).toMatchObject({ titleEn: en.home.heroTitle, bodyEn: "New", bodyHi: "नया" });
    const badges = withDefaults(def("trust_badges"), { items: [{ icon: "star", labelEn: "", labelHi: "" }, { icon: "clock", labelEn: "Fast", labelHi: "तेज़" }] }, defaults.trust_badges);
    expect(badges.items).toEqual([
      { icon: "star", labelEn: en.home.trust.verified, labelHi: hi.home.trust.verified },
      { icon: "clock", labelEn: "Fast", labelHi: "तेज़" },
    ]);
    const extra = withDefaults(def("trust_badges"), { items: [1, 2, 3, 4].map(() => ({ icon: "star", labelEn: "", labelHi: "" })) }, { items: [] });
    expect(extra.items).toEqual([1, 2, 3, 4].map(() => ({ icon: "star", labelEn: undefined, labelHi: undefined })));
    expect(withDefaults(def("how_it_works"), {}, defaults.how_it_works).steps).toEqual(defaults.how_it_works.steps);
  });

  it("an empty CMS shows today's page: default order, install app hidden", () => {
    const sections = buildHome([], defaults, "en");
    expect(sections.map((s) => s.type)).toEqual(["hero", "trust_badges", "featured_services", "how_it_works", "cities", "testimonials", "faq_preview", "partner_cta", "install_cta"]);
    // AC-T12: the two list sections only carry their headings.
    expect(sections[5]!.data).toEqual({ eyebrow: en.home.testimonialsEyebrow, title: en.home.testimonialsTitle });
    expect(sections[6]!.data).toEqual({ eyebrow: en.home.faqEyebrow, title: en.home.faqTitle });
    expect(sections[0]!.data).toEqual({ eyebrow: en.home.eyebrow, title: en.home.heroTitle, accent: en.home.heroTitleAccent, body: en.home.heroBody, cta: en.common.bookService, imageId: "" });
  });

  it("published blocks set the order, visibility and texts, in the page's language", () => {
    const blocks: HomeBlock[] = [
      { type: "hero", content: { sort: 3, visible: true, data: { ...defaults.hero, titleEn: "Fixed today", titleHi: "आज ठीक" } } },
      { type: "install_cta", content: { sort: 0, visible: true, data: defaults.install_cta } },
      { type: "cities", content: { sort: 4, visible: false, data: defaults.cities } },
    ];
    const sections = buildHome(blocks, defaults, "hi");
    expect(sections.map((s) => s.type)).toEqual(["install_cta", "trust_badges", "featured_services", "hero", "how_it_works", "testimonials", "faq_preview", "partner_cta"]);
    expect(sections.find((s) => s.type === "hero")!.data.title).toBe("आज ठीक");
    expect(sections[0]!.data.cta).toBe(hi.home.installCta);
  });
});
