import type { Locale } from "@/lib/i18n/config";
import { isCityKey } from "./city-pages";
import type { Messages } from "@/lib/i18n/messages";
import { isBannerLink } from "./banners";

/*
 * Header and footer menus (AC-T19, 09 §7.10 "How AC-T19 builds it"): which menus there are, an
 * item's types, the code defaults (today's header and footer), the publish check and the form a
 * page gets.
 */

export const MENU_KEYS = ["header", "footer_col_1", "footer_col_2", "footer_col_3", "footer_bottom"] as const;
export type MenuKey = (typeof MENU_KEYS)[number];

export const MENU_ITEM_TYPES = ["page", "service", "url", "auto_services", "auto_cities"] as const;
export type MenuItemType = (typeof MENU_ITEM_TYPES)[number];

export const MENU_LABEL_MAX = 40;
export const MENU_TITLE_MAX = 40;
export const MENU_ITEMS_MAX = 12;
export const MENU_CHILDREN_MAX = 8;

export type MenuItem = {
  id: string;
  type: MenuItemType;
  /** Page slug, service slug or address (`/track`, `https://…`); empty for auto types. */
  target: string;
  labelEn: string;
  labelHi: string;
  visible: boolean;
  newTab: boolean;
  /** Shows "New". */
  badge: boolean;
  /** Header only, one level. */
  children?: MenuItem[];
};

export type MenuContent = { titleEn: string; titleHi: string; items: MenuItem[] };

export function isMenuKey(value: unknown): value is MenuKey {
  return typeof value === "string" && (MENU_KEYS as readonly string[]).includes(value);
}

/** Footer columns and the legal row have a title; the header doesn't. */
export const menuHasTitle = (key: MenuKey) => key !== "header";
/** "Auto: active services / cities" fill a footer column. */
export const menuAllowsAuto = (key: MenuKey) => key.startsWith("footer_col_");
/** Only the header has sub-items. */
export const menuAllowsChildren = (key: MenuKey) => key === "header";
export const isAutoType = (type: MenuItemType) => type === "auto_services" || type === "auto_cities";

/** The app's own pages a site address may lead to (besides home, services and content pages). */
export const APP_PATHS = ["services", "plans", "track", "faq", "contact", "become-a-partner", "login"] as const;

/** What a menu can link to: content pages that are live (built-in or published) and active services. */
export type MenuTargets = {
  pages: ReadonlySet<string>;
  services: readonly { slug: string; en: string; hi: string }[];
};

/**
 * A site address (`/`, `/#…`, `/services`, `/track`, `/services/<active>`, `/<live page>`, a city page
 * `/<city>/<active service>` — P8-T07) or any `https://` address.
 */
export function menuLinkOk(link: string, targets: MenuTargets): boolean {
  if (!isBannerLink(link)) return false;
  if (!link.startsWith("/")) return true;
  const path = link.split(/[?#]/)[0]!.replace(/\/$/, "");
  if (path === "") return true;
  const parts = path.slice(1).split("/");
  if (parts.length === 1) return (APP_PATHS as readonly string[]).includes(parts[0]!) || targets.pages.has(parts[0]!);
  if (parts.length !== 2) return false;
  const activeService = targets.services.some((s) => s.slug === parts[1]);
  return activeService && (parts[0] === "services" || isCityKey(parts[0]));
}

/** Where a site address goes in this language (`/#services` → `/hi#services`); `https://` stays. */
export function menuHref(link: string, locale: Locale): { href: string; external: boolean } {
  if (!link.startsWith("/")) return { href: link, external: true };
  if (link === "/" || link.startsWith("/#") || link.startsWith("/?")) return { href: `/${locale}${link.slice(1)}`, external: false };
  return { href: `/${locale}${link}`, external: false };
}

/**
 * What stops a publish (CONTENT_INCOMPLETE): the titles of a footer menu; for each visible item
 * (and visible sub-item) both labels and a target that works — `<id>:labelEn`, `<id>:page`…
 */
export function menuProblems(key: MenuKey, content: MenuContent, targets: MenuTargets): string[] {
  const problems: string[] = [];
  if (menuHasTitle(key)) {
    if (!content.titleEn.trim()) problems.push("titleEn");
    if (!content.titleHi.trim()) problems.push("titleHi");
  }
  const check = (item: MenuItem) => {
    if (!item.visible) return;
    if (!isAutoType(item.type)) {
      if (!item.labelEn.trim()) problems.push(`${item.id}:labelEn`);
      if (!item.labelHi.trim()) problems.push(`${item.id}:labelHi`);
    }
    if (item.type === "page" && !targets.pages.has(item.target)) problems.push(`${item.id}:page`);
    if (item.type === "service" && !targets.services.some((s) => s.slug === item.target)) problems.push(`${item.id}:service`);
    if (item.type === "url" && !menuLinkOk(item.target, targets)) problems.push(`${item.id}:link`);
    item.children?.forEach(check);
  };
  content.items.forEach(check);
  return problems;
}

/** A link as the page shows it. `href` null: plain text (a city, until city pages exist). */
export type MenuLink = { id: string; label: string; href: string | null; external: boolean; newTab: boolean; badge: boolean; children: MenuLink[] };
export type MenuView = { title: string; items: MenuLink[] };

export type City = { key: string; en: string; hi: string };

/** The menu in one language: hidden items out, auto items expanded, items whose target has gone left out. */
export function menuView(content: MenuContent, targets: MenuTargets, cities: readonly City[], locale: Locale): MenuView {
  const lang = locale === "hi" ? "Hi" : "En";
  const label = (item: MenuItem) => item[`label${lang}`].trim() || item[`label${lang === "Hi" ? "En" : "Hi"}`].trim();
  const link = (item: MenuItem, href: string | null, external = false): MenuLink => ({
    id: item.id,
    label: label(item),
    href,
    external,
    newTab: item.newTab,
    badge: item.badge,
    children: (item.children ?? []).flatMap(expand),
  });
  function expand(item: MenuItem): MenuLink[] {
    if (!item.visible) return [];
    const plain = { external: false, newTab: false, badge: false, children: [] };
    switch (item.type) {
      case "auto_services":
        return targets.services.map((s) => ({ ...plain, id: `${item.id}-${s.slug}`, label: s[locale], href: `/${locale}/services/${s.slug}` }));
      case "auto_cities":
        return cities.map((c) => ({ ...plain, id: `${item.id}-${c.key}`, label: c[locale], href: null }));
      case "page":
        return targets.pages.has(item.target) && label(item) ? [link(item, `/${locale}/${item.target}`)] : [];
      case "service":
        return targets.services.some((s) => s.slug === item.target) && label(item) ? [link(item, `/${locale}/services/${item.target}`)] : [];
      case "url": {
        if (!label(item) || !menuLinkOk(item.target, targets)) return [];
        const { href, external } = menuHref(item.target, locale);
        return [link(item, href, external)];
      }
    }
  }
  return { title: content[`title${lang}`].trim() || content[`title${lang === "Hi" ? "En" : "Hi"}`].trim(), items: content.items.flatMap(expand) };
}

/** Today's header and footer, in both languages: shown until a menu is published, and the editor's starting point. */
export function menuDefault(key: MenuKey, en: Messages, hi: Messages): MenuContent {
  let n = 0;
  const item = (type: MenuItemType, target: string, pick?: (m: Messages) => string): MenuItem => ({
    id: `${key}-${++n}`,
    type,
    target,
    labelEn: pick ? pick(en) : "",
    labelHi: pick ? pick(hi) : "",
    visible: true,
    newTab: false,
    badge: false,
  });
  const titled = (pick: (m: Messages) => string, items: MenuItem[]): MenuContent => ({ titleEn: pick(en), titleHi: pick(hi), items });
  switch (key) {
    case "header":
      return {
        titleEn: "",
        titleHi: "",
        items: [item("url", "/services", (m) => m.nav.services), item("url", "/#how-it-works", (m) => m.nav.howItWorks), item("url", "/#partner", (m) => m.nav.becomePartner)],
      };
    case "footer_col_1":
      return titled((m) => m.footer.services, [item("auto_services", "")]);
    case "footer_col_2":
      return titled(
        (m) => m.footer.help,
        [
          item("url", "/track", (m) => m.footer.track),
          item("url", "/faq", (m) => m.footer.faq),
          item("page", "about", (m) => m.footer.aboutLink),
          item("page", "contact", (m) => m.footer.contact),
          item("url", "/become-a-partner", (m) => m.footer.partner),
        ],
      );
    case "footer_col_3":
      return titled((m) => m.home.citiesEyebrow, [item("auto_cities", "")]);
    case "footer_bottom":
      return titled(
        (m) => m.footer.legal,
        [
          item("page", "privacy", (m) => m.footer.privacy),
          item("page", "terms", (m) => m.footer.terms),
          item("page", "refund-policy", (m) => m.footer.refundPolicy),
          item("page", "partner-terms", (m) => m.footer.partnerTerms),
        ],
      );
  }
}
