import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/messages";
import {
  isMenuKey,
  MENU_KEYS,
  menuAllowsAuto,
  menuAllowsChildren,
  menuDefault,
  menuHasTitle,
  menuHref,
  menuLinkOk,
  menuProblems,
  menuView,
  type MenuContent,
  type MenuItem,
  type MenuTargets,
} from "./menus";

// AC-T19 (09 §7.10): menus, links, the publish check, the page's form, the defaults.

const targets: MenuTargets = {
  pages: new Set(["about", "privacy", "careers"]),
  services: [
    { slug: "ac-repair", en: "AC repair", hi: "AC रिपेयर" },
    { slug: "geyser-repair", en: "Geyser repair", hi: "गीज़र रिपेयर" },
  ],
};
const cities = [
  { key: "begusarai", en: "Begusarai", hi: "बेगूसराय" },
  { key: "patna", en: "Patna", hi: "पटना" },
];
const item = (extra: Partial<MenuItem>): MenuItem => ({ id: "i1", type: "page", target: "careers", labelEn: "Careers", labelHi: "करियर", visible: true, newTab: false, badge: false, ...extra });

describe("menus and their kinds", () => {
  it("keys and what each allows", () => {
    expect(MENU_KEYS.filter(isMenuKey)).toHaveLength(5);
    expect(isMenuKey("partner_footer")).toBe(false);
    expect(isMenuKey(3)).toBe(false);
    expect(MENU_KEYS.filter(menuHasTitle)).toEqual(["footer_col_1", "footer_col_2", "footer_col_3", "footer_bottom"]);
    expect(MENU_KEYS.filter(menuAllowsAuto)).toEqual(["footer_col_1", "footer_col_2", "footer_col_3"]);
    expect(MENU_KEYS.filter(menuAllowsChildren)).toEqual(["header"]);
  });
});

describe("links", () => {
  it("a site address must lead to a page that exists; https anywhere", () => {
    for (const ok of ["/", "/#services", "/?ref=menu", "/track", "/faq/", "/contact", "/careers", "/services/ac-repair", "/services/ac-repair#rates", "/begusarai/ac-repair", "/patna/ac-repair/", "https://example.org/jobs"])
      expect(menuLinkOk(ok, targets), ok).toBe(true);
    for (const bad of ["/nope", "/services/tv-repair", "/services", "/begusarai/tv-repair", "/gaya/ac-repair", "/begusarai", "/en/track", "/a/b/c", "//evil.example", "http://example.org", "javascript:alert(1)", "track"])
      expect(menuLinkOk(bad, targets), bad).toBe(false);
  });

  it("site addresses get the language; outside ones stay", () => {
    expect(menuHref("/", "hi")).toEqual({ href: "/hi", external: false });
    expect(menuHref("/#services", "en")).toEqual({ href: "/en#services", external: false });
    expect(menuHref("/?a=1", "en")).toEqual({ href: "/en?a=1", external: false });
    expect(menuHref("/track", "hi")).toEqual({ href: "/hi/track", external: false });
    expect(menuHref("https://example.org", "en")).toEqual({ href: "https://example.org", external: true });
  });
});

describe("menuProblems", () => {
  it("footer titles, labels of visible items and their targets; hidden items and the header's title aren't checked", () => {
    const content: MenuContent = {
      titleEn: "Company",
      titleHi: "",
      items: [
        item({ id: "a" }),
        item({ id: "b", target: "draft-page", labelHi: "" }),
        item({ id: "c", type: "service", target: "tv-repair" }),
        item({ id: "d", type: "url", target: "/nope", labelEn: " " }),
        item({ id: "e", type: "page", target: "nope", visible: false }),
        item({ id: "f", type: "auto_services", target: "", labelEn: "", labelHi: "" }),
        item({ id: "g", type: "url", target: "/track", children: [item({ id: "g1", target: "nope" }), item({ id: "g2", target: "nope", visible: false })] }),
      ],
    };
    expect(menuProblems("footer_col_2", content, targets)).toEqual(["titleHi", "b:labelHi", "b:page", "c:service", "d:labelEn", "d:link", "g1:page"]);
    expect(menuProblems("header", { ...content, titleEn: "", items: [item({})] }, targets)).toEqual([]);
    expect(menuProblems("footer_bottom", { titleEn: " ", titleHi: "कानूनी", items: [] }, targets)).toEqual(["titleEn"]);
  });
});

describe("menuView", () => {
  const content: MenuContent = {
    titleEn: "Help",
    titleHi: "मदद",
    items: [
      item({ id: "a", newTab: true, badge: true }),
      item({ id: "b", type: "service", target: "ac-repair", labelHi: "" }),
      item({ id: "c", type: "url", target: "https://example.org/jobs", labelEn: "Jobs" }),
      item({ id: "d", type: "auto_services", target: "", labelEn: "", labelHi: "" }),
      item({ id: "e", type: "auto_cities", target: "", labelEn: "", labelHi: "" }),
      item({ id: "gone-page", target: "draft-page" }),
      item({ id: "gone-service", type: "service", target: "tv-repair" }),
      item({ id: "gone-link", type: "url", target: "/nope" }),
      item({ id: "no-label", labelEn: "", labelHi: "" }),
      item({ id: "hidden", visible: false }),
      item({ id: "parent", type: "url", target: "/#services", labelEn: "Services", children: [item({ id: "kid", type: "service", target: "geyser-repair", labelEn: "Geysers" }), item({ id: "hidden-kid", visible: false })] }),
    ],
  };

  it("one language, auto items expanded, gone or hidden ones left out", () => {
    const view = menuView(content, targets, cities, "hi");
    expect(view.title).toBe("मदद");
    expect(view.items.map((i) => [i.id, i.label, i.href])).toEqual([
      ["a", "करियर", "/hi/careers"],
      ["b", "Careers", "/hi/services/ac-repair"], // no Hindi label: the English one
      ["c", "करियर", "https://example.org/jobs"],
      ["d-ac-repair", "AC रिपेयर", "/hi/services/ac-repair"],
      ["d-geyser-repair", "गीज़र रिपेयर", "/hi/services/geyser-repair"],
      ["e-begusarai", "बेगूसराय", null],
      ["e-patna", "पटना", null],
      ["parent", "करियर", "/hi#services"],
    ]);
    expect(view.items[0]).toMatchObject({ newTab: true, badge: true, external: false });
    expect(view.items[2]).toMatchObject({ external: true });
    expect(view.items.at(-1)!.children.map((c) => [c.id, c.href])).toEqual([["kid", "/hi/services/geyser-repair"]]);
  });

  it("English; a missing English title takes the Hindi one", () => {
    const view = menuView({ ...content, titleEn: "" }, targets, cities, "en");
    expect(view.title).toBe("मदद");
    expect(view.items[0]).toMatchObject({ label: "Careers", href: "/en/careers" });
    expect(view.items[3]).toMatchObject({ label: "AC repair", href: "/en/services/ac-repair" });
    expect(menuView({ ...content, titleHi: "" }, targets, cities, "hi").title).toBe("Help");
  });
});

describe("menuDefault", () => {
  const m = (x: unknown) => x as Messages;

  it("today's header and footer, in both languages, and it passes its own check", () => {
    const header = menuDefault("header", m(en), m(hi));
    expect(header.items.map((i) => [i.id, i.target, i.labelEn])).toEqual([
      ["header-1", "/#services", "Services"],
      ["header-2", "/#how-it-works", "How it works"],
      ["header-3", "/#partner", "Become a partner"],
    ]);
    expect(menuDefault("footer_col_1", m(en), m(hi))).toMatchObject({ titleEn: "Services", titleHi: hi.footer.services, items: [{ type: "auto_services" }] });
    expect(menuDefault("footer_col_2", m(en), m(hi)).items.map((i) => `${i.type}:${i.target}`)).toEqual(["url:/track", "url:/faq", "page:about", "page:contact", "url:/become-a-partner"]);
    expect(menuDefault("footer_col_3", m(en), m(hi))).toMatchObject({ titleEn: en.home.citiesEyebrow, items: [{ type: "auto_cities" }] });
    expect(menuDefault("footer_bottom", m(en), m(hi)).items.map((i) => i.target)).toEqual(["privacy", "terms", "refund-policy", "partner-terms"]);
    const all: MenuTargets = { ...targets, pages: new Set(["about", "contact", "privacy", "terms", "refund-policy", "partner-terms"]) };
    for (const key of MENU_KEYS) expect(menuProblems(key, menuDefault(key, m(en), m(hi)), all), key).toEqual([]);
  });
});
