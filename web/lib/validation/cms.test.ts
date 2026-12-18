import { describe, expect, it } from "vitest";
import {
  BLOCK_DATA_MAX_CHARS,
  bannerInput,
  blockDraftInput,
  cityPageInput,
  serviceSeoData,
  faqInput,
  heroSlideInput,
  menuInput,
  mediaDetailsInput,
  moveInput,
  newPageInput,
  pageDraftInput,
  popupInput,
  publishNote,
  schedulePageInput,
  slideOrderInput,
  testimonialInput,
  uuid,
} from "./cms";

// AC-T09 (09 §7): CMS draft, publish note and media detail inputs.

const block = { page: "home", type: "hero", content: { sort: 0, visible: true, data: { titleEn: "Hi" } }, loaded: null };
const page = { slug: "privacy", type: "legal", content: { titleEn: " Privacy ", titleHi: "", bodyEn: "# Text", bodyHi: "" }, loaded: "2026-12-10T05:00:00.000Z" };

describe("blockDraftInput", () => {
  it("a block on a known page with small JSON data", () => {
    expect(blockDraftInput.parse(block)).toEqual(block);
    expect(blockDraftInput.safeParse({ ...block, page: "service:ac-repair", loaded: "2026-12-10T05:00:00.000Z" }).success).toBe(true);
  });

  it("refuses bad pages, types, places, oversized data and extra keys", () => {
    const bad = [
      { ...block, page: "about" },
      { ...block, type: "Hero" },
      { ...block, content: { ...block.content, sort: 1000 } },
      { ...block, content: { ...block.content, sort: 1.5 } },
      { ...block, content: { ...block.content, data: { x: "a".repeat(BLOCK_DATA_MAX_CHARS) } } },
      { ...block, content: { ...block.content, extra: 1 } },
      { ...block, loaded: "yesterday" },
      { ...block, extra: true },
    ];
    for (const input of bad) expect(blockDraftInput.safeParse(input).success).toBe(false);
  });
});

describe("pageDraftInput", () => {
  it("trims texts; a draft may be unfinished (publishing checks both languages, AC-T11)", () => {
    expect(pageDraftInput.parse(page).content).toEqual({ titleEn: "Privacy", titleHi: "", bodyEn: "# Text", bodyHi: "" });
    expect(pageDraftInput.parse({ ...page, content: { ...page.content, titleEn: " ", bodyEn: "" } }).content).toMatchObject({ titleEn: "", bodyEn: "" });
    expect(pageDraftInput.safeParse({ ...page, content: { ...page.content, titleEn: "x".repeat(121) } }).success).toBe(false);
    expect(pageDraftInput.safeParse({ ...page, content: { ...page.content, seoDescriptionEn: "x".repeat(161) } }).success).toBe(false);
    expect(pageDraftInput.safeParse({ ...page, slug: "Privacy" }).success).toBe(false);
    expect(pageDraftInput.safeParse({ ...page, type: "blog" }).success).toBe(false);
  });
});

describe("newPageInput, schedulePageInput (AC-T11)", () => {
  it("a new page: lowercased slug, a type and the English title", () => {
    expect(newPageInput.parse({ slug: " Careers ", type: "info", titleEn: " Careers " })).toEqual({ slug: "careers", type: "info", titleEn: "Careers" });
    expect(newPageInput.safeParse({ slug: "two words", type: "info", titleEn: "x" }).success).toBe(false);
    expect(newPageInput.safeParse({ slug: "careers", type: "info", titleEn: " " }).success).toBe(false);
    expect(newPageInput.safeParse({ slug: "careers", type: "info", titleEn: "x", extra: 1 }).success).toBe(false);
  });

  it("a schedule: an ISO time with its offset, a short note and the re-consent choice", () => {
    const ok = { slug: "privacy", at: "2026-12-14T09:00:00+05:30", note: " v2 ", reconsent: true };
    expect(schedulePageInput.parse(ok)).toEqual({ ...ok, note: "v2" });
    expect(schedulePageInput.safeParse({ ...ok, at: "tomorrow" }).success).toBe(false);
    expect(schedulePageInput.safeParse({ ...ok, reconsent: "yes" }).success).toBe(false);
    expect(schedulePageInput.safeParse({ ...ok, note: "x".repeat(201) }).success).toBe(false);
  });
});

describe("publishNote, mediaDetailsInput, uuid", () => {
  it("note is optional and short", () => {
    expect(publishNote.parse(undefined)).toBeUndefined();
    expect(publishNote.parse(" New hero ")).toBe("New hero");
    expect(publishNote.safeParse("x".repeat(201)).success).toBe(false);
  });

  it("an image needs a name; alt texts may be empty", () => {
    expect(mediaDetailsInput.parse({ name: " Hero ", altEn: " AC ", altHi: "" })).toEqual({ name: "Hero", altEn: "AC", altHi: "" });
    expect(mediaDetailsInput.safeParse({ name: "", altEn: "", altHi: "" }).success).toBe(false);
    expect(mediaDetailsInput.safeParse({ name: "x", altEn: "a".repeat(201), altHi: "" }).success).toBe(false);
  });

  it("ids are uuids", () => {
    expect(uuid.safeParse("0193a5b2-7c1d-7e00-8000-000000000001").success).toBe(true);
    expect(uuid.safeParse("../etc").success).toBe(false);
  });
});

describe("FAQ and testimonial inputs (AC-T12)", () => {
  const faq = { category: "fees", qEn: " Fee? ", qHi: "", aEn: "From {{inspection_fee_from}}.", aHi: "", showOn: ["faq", "service"], serviceId: null, isPublished: false, loaded: null };
  const story = { name: "Ravi K.", city: "patna", textEn: "Great.", textHi: "", rating: 5, photoAssetId: null, reviewId: null, consent: true, isPublished: false, loaded: null };

  it("an FAQ: known category and places, each place once, lengths", () => {
    expect(faqInput.parse(faq)).toEqual({ ...faq, qEn: "Fee?" });
    expect(faqInput.safeParse({ ...faq, id: "0193a5b2-7c1d-7e00-8000-000000000001", serviceId: "0193a5b2-7c1d-7e00-8000-000000000002" }).success).toBe(true);
    expect(faqInput.safeParse({ ...faq, category: "misc" }).success).toBe(false);
    expect(faqInput.safeParse({ ...faq, showOn: ["faq", "faq"] }).success).toBe(false);
    expect(faqInput.safeParse({ ...faq, showOn: ["blog"] }).success).toBe(false);
    expect(faqInput.safeParse({ ...faq, qEn: "x".repeat(201) }).success).toBe(false);
    expect(faqInput.safeParse({ ...faq, extra: 1 }).success).toBe(false);
  });

  it("a testimonial: a known city or none, a 1–5 rating", () => {
    expect(testimonialInput.parse(story)).toEqual(story);
    expect(testimonialInput.safeParse({ ...story, city: null }).success).toBe(true);
    expect(testimonialInput.safeParse({ ...story, city: "delhi" }).success).toBe(false);
    expect(testimonialInput.safeParse({ ...story, rating: 6 }).success).toBe(false);
    expect(testimonialInput.safeParse({ ...story, textEn: "x".repeat(401) }).success).toBe(false);
  });

  it("a move: an id and up or down", () => {
    expect(moveInput.safeParse({ id: "0193a5b2-7c1d-7e00-8000-000000000001", direction: "up" }).success).toBe(true);
    expect(moveInput.safeParse({ id: "0193a5b2-7c1d-7e00-8000-000000000001", direction: "left" }).success).toBe(false);
  });
});

describe("bannerInput (AC-T13)", () => {
  const banner = {
    placement: "app_home",
    messageEn: " Winter offer ",
    messageHi: "सर्दी ऑफ़र",
    link: " /services/geyser-repair ",
    style: "offer",
    cities: ["begusarai"],
    startsAt: "2026-12-01T09:00:00+05:30",
    endsAt: null,
    priority: 5,
    isPublished: false,
    loaded: null,
  };

  it("trims, reads India times as instants, an empty link is none", () => {
    const parsed = bannerInput.parse(banner);
    expect(parsed).toMatchObject({ messageEn: "Winter offer", link: "/services/geyser-repair", cities: ["begusarai"], endsAt: null });
    expect(parsed.startsAt!.toISOString()).toBe("2026-12-01T03:30:00.000Z");
    expect(bannerInput.parse({ ...banner, link: "  " }).link).toBeNull();
    expect(bannerInput.safeParse({ ...banner, id: "0193a5b2-7c1d-7e00-8000-000000000001", loaded: "2026-12-10T05:00:00.000Z" }).success).toBe(true);
  });

  it("refuses bad links, cities, places, priorities, times and site-top cities", () => {
    for (const bad of [
      { link: "//evil.example" },
      { link: "http://example.org" },
      { cities: ["delhi"] },
      { cities: ["patna", "patna"] },
      { placement: "popup" },
      { style: "loud" },
      { priority: 0 },
      { priority: 10 },
      { startsAt: "2026-12-01 09:00" },
      { messageEn: "x".repeat(161) },
      { placement: "site_top" },
      { extra: 1 },
    ])
      expect(bannerInput.safeParse({ ...banner, ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(bannerInput.safeParse({ ...banner, placement: "site_top", cities: [] }).success).toBe(true);
  });
});

describe("heroSlideInput / slideOrderInput (AC-T18)", () => {
  const A = "0193a5b2-7c1d-7e00-8000-000000000001";
  const B = "0193a5b2-7c1d-7e00-8000-000000000002";
  const slide = {
    titleEn: " AC service before summer ",
    titleHi: "गर्मी से पहले AC सर्विस",
    subtitleEn: "",
    subtitleHi: "",
    ctaLabelEn: "Book now",
    ctaLabelHi: "अभी बुक करें",
    link: " https://example.org/offer ",
    desktopAssetId: A,
    mobileAssetId: null,
    startsAt: "2026-12-01T09:00:00+05:30",
    endsAt: null,
    isPublished: true,
    loaded: null,
  };

  it("trims, keeps https or site links, an empty link is none", () => {
    const parsed = heroSlideInput.parse(slide);
    expect(parsed).toMatchObject({ titleEn: "AC service before summer", link: "https://example.org/offer", desktopAssetId: A, mobileAssetId: null });
    expect(parsed.startsAt!.toISOString()).toBe("2026-12-01T03:30:00.000Z");
    expect(heroSlideInput.parse({ ...slide, link: " " }).link).toBeNull();
    expect(heroSlideInput.parse({ ...slide, link: "/services/ac-repair" }).link).toBe("/services/ac-repair");
    expect(heroSlideInput.safeParse({ ...slide, id: B, desktopAssetId: null, loaded: "2026-12-10T05:00:00.000Z" }).success).toBe(true);
  });

  it("refuses long texts, bad links and ids, extra fields", () => {
    for (const bad of [
      { titleEn: "x".repeat(81) },
      { subtitleHi: "x".repeat(161) },
      { ctaLabelEn: "x".repeat(31) },
      { link: "//evil.example" },
      { link: "javascript:alert(1)" },
      { desktopAssetId: "photo.jpg" },
      { endsAt: "tomorrow" },
      { extra: 1 },
    ])
      expect(heroSlideInput.safeParse({ ...slide, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });

  it("an order lists each id once", () => {
    expect(slideOrderInput.parse([B, A])).toEqual([B, A]);
    expect(slideOrderInput.safeParse([]).success).toBe(false);
    expect(slideOrderInput.safeParse([A, A]).success).toBe(false);
    expect(slideOrderInput.safeParse(["x"]).success).toBe(false);
  });
});

describe("menuInput (AC-T19)", () => {
  const item = (extra: Record<string, unknown> = {}) => ({ id: "a1", type: "page", target: " careers ", labelEn: " Careers ", labelHi: "करियर", visible: true, newTab: false, badge: false, ...extra });
  const menu = (key: string, items: unknown[], extra: Record<string, unknown> = {}) => ({ key, content: { titleEn: " Company ", titleHi: "कंपनी", items, ...extra }, loaded: null });

  it("trims; empty sub-item lists are dropped; every type with its target", () => {
    const parsed = menuInput.parse(
      menu("footer_col_2", [
        item({ children: [] }),
        item({ id: "b", type: "service", target: "ac-repair" }),
        item({ id: "c", type: "url", target: "/track" }),
        item({ id: "d", type: "auto_services", target: "", labelEn: "", labelHi: "" }),
        item({ id: "e", type: "auto_cities", target: "" }),
      ]),
    );
    expect(parsed.key).toBe("footer_col_2");
    expect(parsed.content.titleEn).toBe("Company");
    expect(parsed.content.items[0]).toEqual({ id: "a1", type: "page", target: "careers", labelEn: "Careers", labelHi: "करियर", visible: true, newTab: false, badge: false });
    const header = menuInput.parse({ ...menu("header", [item({ children: [item({ id: "k", type: "url", target: "https://example.org" })] })], { titleEn: "", titleHi: "" }), loaded: "2026-12-14T05:00:00.000Z" });
    expect(header.content.items[0]!.children).toHaveLength(1);
    expect(header.loaded).toBe("2026-12-14T05:00:00.000Z");
  });

  it("refuses unknown menus, bad targets, auto items outside footer columns, sub-items outside the header, auto sub-items, repeated ids, a header title", () => {
    const bad = [
      menu("partner_footer", []),
      menu("footer_col_1", [item({ target: "Not A Slug" })]),
      menu("footer_col_1", [item({ type: "url", target: "javascript:alert(1)" })]),
      menu("footer_col_1", [item({ type: "auto_cities", target: "x" })]),
      menu("footer_col_1", [item({ type: "carousel" })]),
      menu("footer_col_1", [item({ id: "has space" })]),
      menu("footer_col_1", [item({ labelEn: "x".repeat(41) })]),
      menu("footer_col_1", [item({ extra: 1 })]),
      menu("footer_bottom", [item({ type: "auto_services", target: "" })]),
      menu("footer_col_1", [item({ children: [item({ id: "k" })] })]),
      menu("header", [item({ children: [item({ id: "k", type: "auto_services", target: "" })] })], { titleEn: "", titleHi: "" }),
      menu("header", [item(), item()], { titleEn: "", titleHi: "" }),
      menu("header", [item({ children: [item()] })], { titleEn: "", titleHi: "" }),
      menu("header", [], { titleEn: "Top", titleHi: "" }),
      menu("header", [], { titleEn: "", titleHi: "ऊपर" }),
      menu("footer_col_1", Array.from({ length: 13 }, (_, i) => item({ id: `i${i}` }))),
      { ...menu("footer_col_1", []), extra: 1 },
    ];
    for (const input of bad) expect(menuInput.safeParse(input).success, JSON.stringify(input).slice(0, 160)).toBe(false);
  });
});

describe("popupInput (AC-T22)", () => {
  const popup = {
    audience: "customers",
    cities: ["begusarai"],
    titleEn: " Winter offer ",
    titleHi: "सर्दी ऑफ़र",
    bodyEn: "30-day warranty",
    bodyHi: "30 दिन की वारंटी",
    imageAssetId: null,
    ctaLabelEn: "Book",
    ctaLabelHi: "बुक करें",
    link: " /services/geyser-repair ",
    trigger: "scroll",
    startsAt: "2026-12-01T09:00:00+05:30",
    endsAt: null,
    isPublished: true,
    loaded: null,
  };

  it("trims, reads India times as instants; an empty link is none", () => {
    const parsed = popupInput.parse(popup);
    expect(parsed).toMatchObject({ titleEn: "Winter offer", link: "/services/geyser-repair", imageAssetId: null, cities: ["begusarai"], trigger: "scroll", endsAt: null });
    expect(parsed.startsAt!.toISOString()).toBe("2026-12-01T03:30:00.000Z");
    expect(popupInput.parse({ ...popup, link: "  " }).link).toBeNull();
    expect(popupInput.safeParse({ ...popup, audience: "visitors", cities: [], id: "0193a5b2-7c1d-7e00-8000-000000000001", loaded: "2026-12-10T05:00:00.000Z" }).success).toBe(true);
  });

  it("refuses bad links, cities, audiences, triggers, lengths, extras and cities for visitors", () => {
    for (const bad of [
      { link: "//evil.example" },
      { link: "javascript:alert(1)" },
      { cities: ["delhi"] },
      { cities: ["patna", "patna"] },
      { audience: "partners" },
      { trigger: "exit" },
      { titleEn: "x".repeat(61) },
      { bodyHi: "x".repeat(241) },
      { ctaLabelEn: "x".repeat(31) },
      { imageAssetId: "nope" },
      { audience: "visitors" },
      { extra: 1 },
    ])
      expect(popupInput.safeParse({ ...popup, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });
});

describe("city pages and service-page SEO (P8-T07)", () => {
  const id = "01a2820a-c5ec-74d8-9fda-8997af5c29af";
  const page = {
    city: "begusarai",
    serviceId: id,
    introEn: "  Intro  ",
    introHi: "",
    areas: { en: [" Vishnupur "], hi: [] },
    seo: { titleEn: "", titleHi: "", descriptionEn: "", descriptionHi: "" },
    isPublished: false,
    loaded: null,
  };

  it("takes a page and trims its texts", () => {
    const r = cityPageInput.safeParse(page);
    expect(r.success && r.data.introEn).toBe("Intro");
    expect(r.success && r.data.areas.en).toEqual(["Vishnupur"]);
    expect(cityPageInput.safeParse({ ...page, loaded: "2026-12-18T05:00:00.000Z" }).success).toBe(true);
  });

  it("refuses unknown cities, long texts, too many or empty areas and extra keys", () => {
    for (const bad of [
      { city: "gaya" },
      { serviceId: "ac-repair" },
      { introEn: "x".repeat(1001) },
      { areas: { en: Array.from({ length: 21 }, (_, i) => `Area ${i}`), hi: [] } },
      { areas: { en: ["  "], hi: [] } },
      { areas: { en: ["x".repeat(61)], hi: [] } },
      { seo: { ...page.seo, titleEn: "x".repeat(61) } },
      { seo: { ...page.seo, descriptionHi: "x".repeat(161) } },
      { extra: 1 },
    ])
      expect(cityPageInput.safeParse({ ...page, ...bad }).success, JSON.stringify(bad)).toBe(false);
  });

  it("service SEO: texts up to the limits and a media id or nothing", () => {
    const seo = { titleEn: "AC repair", titleHi: "", descriptionEn: "", descriptionHi: "", imageId: "" };
    expect(serviceSeoData.safeParse(seo).success).toBe(true);
    expect(serviceSeoData.safeParse({ ...seo, imageId: id }).success).toBe(true);
    for (const bad of [{ imageId: "pic.png" }, { titleHi: "x".repeat(61) }, { extra: 1 }]) expect(serviceSeoData.safeParse({ ...seo, ...bad }).success).toBe(false);
  });
});
