import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";
import { getDb } from "@/lib/db/client";
import { CATALOG_TAG, getCatalog } from "@/lib/catalog/cached";
import { getAllSettings } from "@/lib/data/settings";
import { readRazorpayConfig } from "@/lib/payments/config";
import { defaultSettings } from "@/lib/settings/registry";
import { SETTINGS_TAG } from "@/lib/settings/cached";
import { buildTokenValues } from "./token-values";
import type { TokenValues } from "./tokens";
import { readBlocks, readCmsSettings, readConsentValue, readMediaInfo, readPage, readPublishedPageSlugs, type MediaInfo } from "@/lib/data/cms";
import { parseConsentState, type ConsentState } from "@/lib/legal/consent";
import type { CmsPageType } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import { loadMessages } from "@/lib/i18n/messages";
import { buildHome, HOME_PAGE, homeDefaults, type HomeSection } from "./home";
import { mergeSiteSettings, publicSiteSettings, siteSettingDefaults, type PublicSiteSettings } from "./site-settings";
import { localize } from "./localize";
import { readCityPage, readPublishedCityPages } from "@/lib/data/cms-city-pages";
import { areasFor, isCityKey, pick } from "./city-pages";
import { seoTexts, SERVICE_SEO_BLOCK, servicePage } from "./service-seo";
import { blockTag, CMS_ANNOUNCEMENT_TAG, CMS_BANNERS_TAG, CMS_CITY_PAGES_TAG, CMS_CONSENT_TAG, CMS_POPUPS_TAG, CMS_HERO_SLIDES_TAG, CMS_FAQS_TAG, CMS_MEDIA_TAG, CMS_MENUS_TAG, CMS_PAGES_TAG, CMS_SETTINGS_TAG, CMS_TESTIMONIALS_TAG, CMS_THEME_TAG, pageTag } from "./tags";
import { readFaqs, readTestimonials } from "@/lib/data/cms-lists";
import { builtinFaqs, faqsFor, type FaqPlace, type FaqView } from "./faqs";
import { cityName } from "./testimonials";
import { readBanners } from "@/lib/data/banners";
import { BANNER_CACHE_MAX, bannerView, liveBanners, secondsToNextEdge, type BannerPlace, type BannerView } from "./banners";
import { readHeroSlides } from "@/lib/data/hero-slides";
import { shownSlides, slideView, type SlideView } from "./hero-slides";
import { readMenus } from "@/lib/data/menus";
import { MENU_KEYS, menuDefault, menuView, type MenuKey, type MenuView } from "./menus";
import { CITIES } from "@/lib/catalog/cities";
import { FIXED_PAGES } from "./pages";
import { readTheme } from "@/lib/data/theme";
import { readAnnouncement } from "@/lib/data/announcement";
import { announcementView, type AnnouncementLineView } from "./announcement";
import { readPopups } from "@/lib/data/popups";
import { livePopup, popupView, type PopupAudience, type PopupView } from "./popups";
import { activeAccent, DEFAULT_THEME, secondsToThemeEdge, themeColor, themeCss, type FestiveAccent, type ThemePreset } from "@/lib/brand/theme";

/*
 * What public pages read from the CMS (AC-T09, 09 §7.3), cached per page under its own tag:
 * publishing a page's blocks expires `cms:<page>` only (expireTags in the publish action). Outside
 * Draft Mode only published content is returned; in Draft Mode (staff preview) the drafts, and
 * nothing is cached. Both languages come back as one (lib/cms/localize.ts).
 */

export type CmsBlockView = { type: string; data: Record<string, unknown> };

export async function getBlocks(page: string, locale: Locale): Promise<CmsBlockView[]> {
  "use cache";
  cacheLife("settings");
  cacheTag(blockTag(page));
  const { isEnabled } = await draftMode();
  if (!getDb()) return [];
  const rows = await readBlocks(page, { draft: isEnabled });
  return rows.map((r) => ({ type: r.type, data: localize(r.content.data, locale) as Record<string, unknown> }));
}

export type CmsPageView = {
  slug: string;
  type: CmsPageType;
  title: string;
  body: string;
  seoTitle: string | null;
  seoDescription: string | null;
  publishedAt: Date | null;
};

export async function getPage(slug: string, locale: Locale): Promise<CmsPageView | null> {
  "use cache";
  cacheLife("settings");
  cacheTag(pageTag(slug));
  const { isEnabled } = await draftMode();
  if (!getDb()) return null;
  const row = await readPage(slug, { draft: isEnabled });
  if (!row) return null;
  const c = localize(row.content, locale) as { title: string; body: string; seoTitle?: string; seoDescription?: string };
  return { slug: row.slug, type: row.type, title: c.title, body: c.body, seoTitle: c.seoTitle || null, seoDescription: c.seoDescription || null, publishedAt: row.publishedAt };
}

export async function getCmsSettings(): Promise<Record<string, unknown>> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_SETTINGS_TAG);
  return getDb() ? readCmsSettings() : {};
}

/** The custom pages that are live (AC-T11): static params and the sitemap. */
export async function getPublishedPageSlugs(): Promise<string[]> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_PAGES_TAG);
  return getDb() ? readPublishedPageSlugs() : [];
}

/** The re-consent versions (AC-T11), compared on every customer and partner app page. */
export async function getConsentState(): Promise<ConsentState> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_CONSENT_TAG);
  return parseConsentState(getDb() ? await readConsentValue() : null);
}

export type HomeContent = { sections: HomeSection[]; media: Record<string, MediaInfo> };

/**
 * The home page's sections (AC-T10): published blocks over the code defaults, in one language,
 * plus the size and alt texts of the images they show. Tagged `cms:home` (publishing) and
 * `cms:media` (an image edited or deleted).
 */
export async function getHomeContent(locale: Locale): Promise<HomeContent> {
  "use cache";
  cacheLife("settings");
  cacheTag(blockTag(HOME_PAGE), CMS_MEDIA_TAG);
  const { isEnabled } = await draftMode();
  const [en, hi] = await Promise.all([loadMessages("en"), loadMessages("hi")]);
  const rows = getDb() ? await readBlocks(HOME_PAGE, { draft: isEnabled, withHidden: true }) : [];
  const sections = buildHome(rows, homeDefaults(en, hi), locale);
  const ids = sections.map((s) => s.data.imageId).filter((id): id is string => typeof id === "string" && id !== "");
  const media = ids.length ? Object.fromEntries(await readMediaInfo(ids)) : {};
  return { sections, media };
}

/** Site settings for public pages (AC-T10), in one language, over today's texts. */
export async function getSiteSettings(locale: Locale): Promise<PublicSiteSettings> {
  const [saved, en, hi] = await Promise.all([getCmsSettings(), loadMessages("en"), loadMessages("hi")]);
  return publicSiteSettings(mergeSiteSettings(saved, siteSettingDefaults(en, hi)), locale);
}

/**
 * Today's token values for public pages (AC-T24, 09 §7.8). Expired with the settings, the catalog
 * or the site settings, so a page using `{{warranty_days}}` follows Settings without a republish.
 */
export async function getTokenValues(locale: Locale): Promise<TokenValues> {
  "use cache";
  cacheLife("settings");
  cacheTag(SETTINGS_TAG, CATALOG_TAG, CMS_SETTINGS_TAG);
  const [settings, services, site] = await Promise.all([getDb() ? getAllSettings() : defaultSettings(), getCatalog(), getSiteSettings(locale)]);
  return buildTokenValues({ settings, site: { email: site.email, hours: site.hours }, services, onlinePayments: readRazorpayConfig() !== null }, locale);
}

/**
 * The FAQs one place shows (AC-T12), in one language with tokens filled: the table's, or the
 * built-in questions while it is empty. Expired with `cms:faqs` and the token sources.
 */
export async function getFaqs(place: FaqPlace, locale: Locale, serviceId: string | null = null): Promise<FaqView[]> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_FAQS_TAG, SETTINGS_TAG, CATALOG_TAG, CMS_SETTINGS_TAG);
  const { isEnabled } = await draftMode();
  const [values, en, hi, rows] = await Promise.all([getTokenValues(locale), loadMessages("en"), loadMessages("hi"), getDb() ? readFaqs() : []]);
  return faqsFor(rows.length ? rows : builtinFaqs(en, hi), place, values, locale, { serviceId, drafts: isEnabled });
}

export type TestimonialView = { id: string; name: string; city: string | null; text: string; rating: number; photo: ({ id: string } & MediaInfo) | null };

/** Published testimonials (AC-T12; all of them in Draft Mode), in their order, with their photos' size and alt. */
export async function getTestimonials(locale: Locale): Promise<TestimonialView[]> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_TESTIMONIALS_TAG, CMS_MEDIA_TAG);
  const { isEnabled } = await draftMode();
  if (!getDb()) return [];
  const rows = await readTestimonials({ drafts: isEnabled });
  const ids = rows.map((r) => r.photoAssetId).filter((id): id is string => id !== null);
  const media = await readMediaInfo(ids);
  return rows.map((r) => {
    const photo = r.photoAssetId ? media.get(r.photoAssetId) : undefined;
    return {
      id: r.id,
      name: r.name,
      city: cityName(r.city, locale),
      text: locale === "hi" ? r.textHi : r.textEn,
      rating: r.rating,
      photo: photo && r.photoAssetId ? { id: r.photoAssetId, ...photo } : null,
    };
  });
}

/**
 * The banners live now in one placement (AC-T13), best first, tokens filled; each visitor's city
 * filter comes after (`forCity`). Cached until the next start or end time of any of them (60 s – 1 h),
 * so a scheduled banner shows and ends on time without a cron; `cms:banners` expires on a change.
 */
export async function getBanners(placement: BannerPlace, locale: Locale): Promise<BannerView[]> {
  "use cache";
  cacheTag(CMS_BANNERS_TAG, SETTINGS_TAG, CATALOG_TAG, CMS_SETTINGS_TAG);
  if (!getDb()) {
    cacheLife({ stale: 60, revalidate: BANNER_CACHE_MAX, expire: 86_400 });
    return [];
  }
  const [rows, values] = await Promise.all([readBanners(placement), getTokenValues(locale)]);
  const now = new Date();
  cacheLife({ stale: 60, revalidate: secondsToNextEdge(rows, now), expire: 86_400 });
  return liveBanners(rows, now).map((b) => bannerView(b, values, locale));
}

/**
 * The home hero's slides (AC-T18): the first 4 live ones in the list's order, one language, tokens
 * filled, images with their size and alt text (a slide whose desktop image is gone is left out).
 * Cached until the next start or end time of a published slide (60 s – 1 h), like banners; in
 * Draft Mode drafts show too. Empty = the hero block shows as before.
 */
export async function getHeroSlides(locale: Locale): Promise<SlideView[]> {
  "use cache";
  cacheTag(CMS_HERO_SLIDES_TAG, CMS_MEDIA_TAG, SETTINGS_TAG, CATALOG_TAG, CMS_SETTINGS_TAG);
  if (!getDb()) {
    cacheLife({ stale: 60, revalidate: BANNER_CACHE_MAX, expire: 86_400 });
    return [];
  }
  const { isEnabled } = await draftMode();
  const [rows, values] = await Promise.all([readHeroSlides(), getTokenValues(locale)]);
  const now = new Date();
  cacheLife({ stale: 60, revalidate: secondsToNextEdge(rows, now), expire: 86_400 });
  const shown = shownSlides(rows, now, { drafts: isEnabled });
  const media = await readMediaInfo(shown.flatMap((s) => [s.desktopAssetId, s.mobileAssetId]).filter((id): id is string => id !== null));
  return shown.map((s) => slideView(s, media, values, locale)).filter((v): v is SlideView => v !== null);
}

/**
 * The header and footer menus in one language (AC-T19, 09 §7.10): the published copy (the draft
 * in Draft Mode), else the code default. Expired by a menu publish, a catalog change (auto
 * services, service links) or a page publish (page links).
 */
export async function getMenus(locale: Locale): Promise<Record<MenuKey, MenuView>> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_MENUS_TAG, CATALOG_TAG, CMS_PAGES_TAG);
  const { isEnabled } = await draftMode();
  const [en, hi, services, published, rows] = await Promise.all([
    loadMessages("en"),
    loadMessages("hi"),
    getCatalog(),
    getDb() ? readPublishedPageSlugs() : [],
    getDb() ? readMenus() : new Map(),
  ]);
  const targets = {
    pages: new Set([...FIXED_PAGES.map((p) => p.slug), ...published]),
    services: services.map((s) => ({ slug: s.slug, en: s.name.en, hi: s.name.hi || s.name.en })),
  };
  return Object.fromEntries(
    MENU_KEYS.map((key) => {
      const row = rows.get(key);
      const content = (isEnabled ? row?.draft : undefined) ?? row?.published ?? menuDefault(key, en, hi);
      return [key, menuView(content, targets, CITIES, locale)];
    }),
  ) as Record<MenuKey, MenuView>;
}

export type ThemeView = {
  preset: ThemePreset;
  accent: FestiveAccent | null;
  /** The root layout's `<style>` (empty: today's colours). */
  css: string;
  /** Viewport and manifest `theme-color`. */
  color: string;
  /** The logo picture's address, in place of the house mark (null: the mark). */
  logo: string | null;
  /** The app icon PNG's id (the `?v=` of the icon addresses; null: today's icons). */
  iconFileId: string | null;
  /** The colour around the icon in the maskable and iOS icons. */
  iconBackground: string;
};

/**
 * The theme (AC-T20, 09 §7.9), read by the root layout on every page. Cached until the festive
 * accent's next start or end (60 s – 1 h) with a 5-minute `stale`, so it stays in the static shell;
 * `cms:theme` expires on a save. Without a database: today's look.
 */
export async function getTheme(): Promise<ThemeView> {
  "use cache";
  cacheTag(CMS_THEME_TAG, CMS_MEDIA_TAG);
  const now = new Date();
  const theme = getDb() ? (await readTheme()).theme : DEFAULT_THEME;
  cacheLife({ stale: 300, revalidate: secondsToThemeEdge(theme, now), expire: 86_400 });
  const accent = activeAccent(theme, now);
  return {
    preset: theme.preset,
    accent,
    css: themeCss(theme.preset, accent),
    color: themeColor(theme.preset),
    logo: theme.logoId ? `/api/files/${theme.logoId}` : null,
    iconFileId: theme.appIcon?.fileId ?? null,
    iconBackground: theme.appIcon?.background ?? "#ffffff",
  };
}

/**
 * The announcement bar's lines in one language (AC-T22): own lines and the derived ones, tokens
 * filled. Expired on save (`cms:announcement`) and with the token values. Empty = no bar.
 */
export async function getAnnouncement(locale: Locale): Promise<AnnouncementLineView[]> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_ANNOUNCEMENT_TAG, SETTINGS_TAG, CATALOG_TAG, CMS_SETTINGS_TAG);
  if (!getDb()) return [];
  const [{ value }, values, en, hi] = await Promise.all([readAnnouncement(), getTokenValues(locale), loadMessages("en"), loadMessages("hi")]);
  const templates = {
    cities: { en: en.announcement.derived.cities, hi: hi.announcement.derived.cities },
    fee: { en: en.announcement.derived.fee, hi: hi.announcement.derived.fee },
  };
  return announcementView(value, templates, values, locale);
}

/**
 * The live popup of an audience in one language (AC-T22), or null. Cached until the next start or
 * end of one of its published popups (60 s – 1 h), like banners; the caller filters by city.
 */
export async function getPopup(audience: PopupAudience, locale: Locale): Promise<PopupView | null> {
  "use cache";
  cacheTag(CMS_POPUPS_TAG, CMS_MEDIA_TAG, SETTINGS_TAG, CATALOG_TAG, CMS_SETTINGS_TAG);
  if (!getDb()) {
    cacheLife({ stale: 60, revalidate: BANNER_CACHE_MAX, expire: 86_400 });
    return null;
  }
  const rows = await readPopups(audience);
  const now = new Date();
  cacheLife({ stale: 60, revalidate: secondsToNextEdge(rows, now), expire: 86_400 });
  const live = livePopup(rows, now);
  if (!live) return null;
  const [values, media] = await Promise.all([getTokenValues(locale), readMediaInfo(live.imageAssetId ? [live.imageAssetId] : [])]);
  return popupView(live, media, values, locale);
}

export type CityPageView = { intro: string; areas: string[]; title: string; description: string; published: boolean };

/**
 * A city page's CMS texts in one language (P8-T07): published, or in Draft Mode the saved row
 * whatever its state; null = nothing (the page uses its code defaults and is `noindex`).
 */
export async function getCityPage(city: string, serviceId: string, locale: Locale): Promise<CityPageView | null> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_CITY_PAGES_TAG);
  const { isEnabled } = await draftMode();
  if (!getDb()) return null;
  const row = await readCityPage(city, serviceId, { draft: isEnabled });
  if (!row) return null;
  const seo = seoTexts(row.seo, locale);
  return { intro: pick(row.introEn, row.introHi, locale), areas: areasFor(row.areas, locale), ...seo, published: row.isPublished };
}

/** The published city pages (sitemap); the caller keeps those of active services. */
export async function getPublishedCityPages(): Promise<{ city: string; serviceId: string }[]> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_CITY_PAGES_TAG);
  if (!getDb()) return [];
  return (await readPublishedCityPages()).filter((r) => isCityKey(r.city));
}

/** A service page's published search texts and share image (P8-T07); empty strings = the defaults. */
export async function getServiceSeo(slug: string, locale: Locale): Promise<{ title: string; description: string; imageId: string }> {
  const blocks = await getBlocks(servicePage(slug), locale);
  const data = blocks.find((b) => b.type === SERVICE_SEO_BLOCK)?.data ?? {};
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string).trim() : "");
  return { title: text("title"), description: text("description"), imageId: text("imageId") };
}
