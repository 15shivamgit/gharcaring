import { z } from "zod";
import { isBlockPage, isBlockType, isPageSlug } from "@/lib/cms/tags";
import { cmsPageTypes } from "@/lib/db/schema/enums";
import { CITIES } from "@/lib/catalog/cities";
import { FAQ_A_MAX, FAQ_CATEGORIES, FAQ_PLACES, FAQ_Q_MAX } from "@/lib/cms/faqs";
import { TESTIMONIAL_NAME_MAX, TESTIMONIAL_TEXT_MAX } from "@/lib/cms/testimonials";
import { SLIDE_CTA_MAX, SLIDE_SUBTITLE_MAX, SLIDE_TITLE_MAX } from "@/lib/cms/hero-slides";
import { audienceHasCities, POPUP_AUDIENCES, POPUP_BODY_MAX, POPUP_CTA_MAX, POPUP_TITLE_MAX, POPUP_TRIGGERS } from "@/lib/cms/popups";
import {
  isAutoType,
  isMenuKey,
  MENU_CHILDREN_MAX,
  MENU_ITEM_TYPES,
  MENU_ITEMS_MAX,
  MENU_LABEL_MAX,
  MENU_TITLE_MAX,
  menuAllowsAuto,
  menuAllowsChildren,
  menuHasTitle,
  type MenuContent,
  type MenuKey,
} from "@/lib/cms/menus";
import { CITY_AREA_MAX, CITY_AREAS_MAX, CITY_INTRO_MAX, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX } from "@/lib/cms/city-pages";
import { BANNER_MESSAGE_MAX, BANNER_PLACES, BANNER_PRIORITY_MAX, BANNER_PRIORITY_MIN, BANNER_STYLES, isBannerLink, placeHasCities } from "@/lib/cms/banners";

/*
 * Input rules for the CMS foundation (AC-T09, 09 §7): a block draft, a page draft, a publish note
 * and a site image's name and alt texts. The editors that fill `data` come with AC-T10; here a
 * block's data only has to be a small JSON object.
 */

const trimmed = (max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().max(max, "tooLong"));
const required = (max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1, "required").max(max, "tooLong"));

/** Optimistic lock: the `updatedAt` the editor loaded (ISO), or null for a new block/page. */
const loaded = z.iso.datetime().nullable();

/** A block's whole draft stays under 64 KB of JSON. */
export const BLOCK_DATA_MAX_CHARS = 64_000;

export const blockDraftInput = z
  .object({
    page: z.string().refine(isBlockPage, "page"),
    type: z.string().refine(isBlockType, "type"),
    content: z
      .object({
        sort: z.number().int().min(0).max(999),
        visible: z.boolean(),
        data: z.record(z.string(), z.unknown()),
      })
      .strict()
      .refine((c) => JSON.stringify(c.data).length <= BLOCK_DATA_MAX_CHARS, "tooLong"),
    loaded,
  })
  .strict();
export type BlockDraftInput = z.output<typeof blockDraftInput>;

export const pageDraftInput = z
  .object({
    slug: z.string().refine(isPageSlug, "slug"),
    type: z.enum(cmsPageTypes),
    content: z
      .object({
        // A draft may be unfinished; publishing checks both languages (lib/cms/pages.ts).
        titleEn: trimmed(120),
        titleHi: trimmed(120),
        bodyEn: trimmed(50_000),
        bodyHi: trimmed(50_000),
        seoTitleEn: trimmed(70).optional(),
        seoTitleHi: trimmed(70).optional(),
        seoDescriptionEn: trimmed(160).optional(),
        seoDescriptionHi: trimmed(160).optional(),
      })
      .strict(),
    loaded,
  })
  .strict();
export type PageDraftInput = z.output<typeof pageDraftInput>;

export const publishNote = trimmed(200).optional();

/** "New page" (AC-T11): a custom page's slug, type and English title. */
export const newPageInput = z
  .object({
    slug: z.string().trim().toLowerCase().refine(isPageSlug, "slug"),
    type: z.enum(cmsPageTypes),
    titleEn: required(120),
  })
  .strict();

/** "Publish at <time>" (AC-T11): an ISO time, an optional note and the re-consent choice. */
export const schedulePageInput = z
  .object({
    slug: z.string().refine(isPageSlug, "slug"),
    at: z.iso.datetime({ offset: true }),
    note: trimmed(200).optional(),
    reconsent: z.boolean(),
  })
  .strict();

/** "Legal reviewed" on a published legal version (AC-T24): the reviewer's name and the day (YYYY-MM-DD). */
export const legalReviewInput = z
  .object({
    versionId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    name: required(120),
    on: z.iso.date(),
  })
  .strict();

export const mediaDetailsInput = z
  .object({
    name: required(120),
    altEn: trimmed(200),
    altHi: trimmed(200),
  })
  .strict();
export type MediaDetailsInput = z.output<typeof mediaDetailsInput>;

export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

/** An FAQ as the editor saves it (AC-T12): `id` absent for a new one. Empty texts are fine until it is published. */
export const faqInput = z
  .object({
    id: uuid.optional(),
    category: z.enum(FAQ_CATEGORIES),
    qEn: trimmed(FAQ_Q_MAX),
    qHi: trimmed(FAQ_Q_MAX),
    aEn: trimmed(FAQ_A_MAX),
    aHi: trimmed(FAQ_A_MAX),
    showOn: z.array(z.enum(FAQ_PLACES)).max(FAQ_PLACES.length).refine((a) => new Set(a).size === a.length, "duplicate"),
    serviceId: uuid.nullable(),
    isPublished: z.boolean(),
    loaded,
  })
  .strict();
export type FaqInput = z.output<typeof faqInput>;

/** A testimonial as the editor saves it (AC-T12). */
export const testimonialInput = z
  .object({
    id: uuid.optional(),
    name: trimmed(TESTIMONIAL_NAME_MAX),
    city: z.enum(CITIES.map((c) => c.key) as [string, ...string[]]).nullable(),
    textEn: trimmed(TESTIMONIAL_TEXT_MAX),
    textHi: trimmed(TESTIMONIAL_TEXT_MAX),
    rating: z.number().int().min(1).max(5),
    photoAssetId: uuid.nullable(),
    reviewId: uuid.nullable(),
    consent: z.boolean(),
    isPublished: z.boolean(),
    loaded,
  })
  .strict();
export type TestimonialInput = z.output<typeof testimonialInput>;

/** Move up / down in its list. */
export const moveInput = z.object({ id: uuid, direction: z.enum(["up", "down"]) }).strict();

const instant = z.iso
  .datetime({ offset: true })
  .transform((v) => new Date(v))
  .nullable();

/**
 * A banner as the editor saves it (AC-T13). Empty messages are fine until it is published; an
 * empty link is none. Site-top banners have no cities (website visitors aren't signed in).
 */
export const bannerInput = z
  .object({
    id: uuid.optional(),
    placement: z.enum(BANNER_PLACES),
    messageEn: trimmed(BANNER_MESSAGE_MAX),
    messageHi: trimmed(BANNER_MESSAGE_MAX),
    link: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().refine((s) => s === "" || isBannerLink(s), "link"))
      .transform((s) => (s === "" ? null : s)),
    style: z.enum(BANNER_STYLES),
    cities: z
      .array(z.enum(CITIES.map((c) => c.key) as [string, ...string[]]))
      .max(CITIES.length)
      .refine((a) => new Set(a).size === a.length, "duplicate"),
    startsAt: instant,
    endsAt: instant,
    priority: z.number().int().min(BANNER_PRIORITY_MIN).max(BANNER_PRIORITY_MAX),
    isPublished: z.boolean(),
    loaded,
  })
  .strict()
  .refine((b) => placeHasCities(b.placement) || b.cities.length === 0, { path: ["cities"], message: "site_top" });
export type BannerInput = z.output<typeof bannerInput>;

const optionalUuid = uuid.nullable();

/**
 * A hero slide as the editor saves it (AC-T18). Texts may be empty until it is published; an empty
 * link is none (the services list). The images are media-library ids (checked by the service).
 */
export const heroSlideInput = z
  .object({
    id: uuid.optional(),
    titleEn: trimmed(SLIDE_TITLE_MAX),
    titleHi: trimmed(SLIDE_TITLE_MAX),
    subtitleEn: trimmed(SLIDE_SUBTITLE_MAX),
    subtitleHi: trimmed(SLIDE_SUBTITLE_MAX),
    ctaLabelEn: trimmed(SLIDE_CTA_MAX),
    ctaLabelHi: trimmed(SLIDE_CTA_MAX),
    link: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().refine((s) => s === "" || isBannerLink(s), "link"))
      .transform((s) => (s === "" ? null : s)),
    desktopAssetId: optionalUuid,
    mobileAssetId: optionalUuid,
    startsAt: instant,
    endsAt: instant,
    isPublished: z.boolean(),
    loaded,
  })
  .strict();
export type HeroSlideInput = z.output<typeof heroSlideInput>;

/**
 * A popup as the editor saves it (AC-T22). Texts may be empty until it is published; an empty link
 * is no button. Website visitors' popups have no cities (they aren't signed in). The picture is a
 * media-library id (checked by the service).
 */
export const popupInput = z
  .object({
    id: uuid.optional(),
    audience: z.enum(POPUP_AUDIENCES),
    cities: z
      .array(z.enum(CITIES.map((c) => c.key) as [string, ...string[]]))
      .max(CITIES.length)
      .refine((a) => new Set(a).size === a.length, "duplicate"),
    titleEn: trimmed(POPUP_TITLE_MAX),
    titleHi: trimmed(POPUP_TITLE_MAX),
    bodyEn: trimmed(POPUP_BODY_MAX),
    bodyHi: trimmed(POPUP_BODY_MAX),
    imageAssetId: optionalUuid,
    ctaLabelEn: trimmed(POPUP_CTA_MAX),
    ctaLabelHi: trimmed(POPUP_CTA_MAX),
    link: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().refine((s) => s === "" || isBannerLink(s), "link"))
      .transform((s) => (s === "" ? null : s)),
    trigger: z.enum(POPUP_TRIGGERS),
    startsAt: instant,
    endsAt: instant,
    isPublished: z.boolean(),
    loaded,
  })
  .strict()
  .refine((p) => audienceHasCities(p.audience) || p.cities.length === 0, { path: ["cities"], message: "visitors" });
export type PopupInput = z.output<typeof popupInput>;

/** The slides' new order: every id the editor listed, once each. */
export const slideOrderInput = z
  .array(uuid)
  .min(1)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, "duplicate");

/** A menu item (AC-T19): its target fits its type (a page or service slug, an address, nothing for auto items). */
const menuItemBase = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    type: z.enum(MENU_ITEM_TYPES),
    target: z.string().transform((s) => s.trim()),
    labelEn: trimmed(MENU_LABEL_MAX),
    labelHi: trimmed(MENU_LABEL_MAX),
    visible: z.boolean(),
    newTab: z.boolean(),
    badge: z.boolean(),
  })
  .strict()
  .superRefine((item, ctx) => {
    const ok =
      item.type === "page" || item.type === "service" ? isPageSlug(item.target) : item.type === "url" ? isBannerLink(item.target) : item.target === "";
    if (!ok) ctx.addIssue({ code: "custom", path: ["target"], message: "target" });
  });
const menuItem = z.intersection(menuItemBase, z.object({ children: z.array(menuItemBase).max(MENU_CHILDREN_MAX).optional() }).strict().partial());

/**
 * A menu's draft: titles only on footer menus, auto items only in footer columns, sub-items only
 * in the header (never auto ones), every id once.
 */
export const menuInput = z
  .object({
    key: z.string().refine(isMenuKey, "menu"),
    content: z
      .object({
        titleEn: trimmed(MENU_TITLE_MAX),
        titleHi: trimmed(MENU_TITLE_MAX),
        items: z.array(menuItem).max(MENU_ITEMS_MAX),
      })
      .strict(),
    loaded,
  })
  .strict()
  .superRefine(({ key, content }, ctx) => {
    if (!isMenuKey(key)) return;
    if (!menuHasTitle(key) && (content.titleEn || content.titleHi)) ctx.addIssue({ code: "custom", path: ["content", "titleEn"], message: "title" });
    const ids = new Set<string>();
    content.items.forEach((item, i) => {
      const all = [item, ...(item.children ?? [])];
      if (isAutoType(item.type) && !menuAllowsAuto(key)) ctx.addIssue({ code: "custom", path: ["content", "items", i, "type"], message: "auto" });
      if (item.children?.length && !menuAllowsChildren(key)) ctx.addIssue({ code: "custom", path: ["content", "items", i, "children"], message: "children" });
      if (item.children?.some((c) => isAutoType(c.type))) ctx.addIssue({ code: "custom", path: ["content", "items", i, "children"], message: "auto" });
      for (const x of all) {
        if (ids.has(x.id)) ctx.addIssue({ code: "custom", path: ["content", "items", i, "id"], message: "duplicate" });
        ids.add(x.id);
      }
    });
  })
  .transform(({ key, content, loaded: l }) => ({
    key: key as MenuKey,
    content: {
      ...content,
      // No empty `children` arrays in the stored JSON.
      items: content.items.map(({ children, ...item }) => (children?.length ? { ...item, children } : item)),
    } as MenuContent,
    loaded: l,
  }));
export type MenuInput = z.output<typeof menuInput>;

/** A city page as its editor saves it (P8-T07 + AC-T14). Lengths are checked here; publishing adds lib/cms/city-pages.ts. */
const areaList = z.array(trimmed(CITY_AREA_MAX).pipe(z.string().min(1, "required"))).max(CITY_AREAS_MAX, "tooMany");
export const cityPageInput = z
  .object({
    city: z.enum(CITIES.map((c) => c.key) as [string, ...string[]]),
    serviceId: uuid,
    introEn: trimmed(CITY_INTRO_MAX),
    introHi: trimmed(CITY_INTRO_MAX),
    areas: z.object({ en: areaList, hi: areaList }).strict(),
    seo: z
      .object({
        titleEn: trimmed(SEO_TITLE_MAX),
        titleHi: trimmed(SEO_TITLE_MAX),
        descriptionEn: trimmed(SEO_DESCRIPTION_MAX),
        descriptionHi: trimmed(SEO_DESCRIPTION_MAX),
      })
      .strict(),
    isPublished: z.boolean(),
    loaded,
  })
  .strict();
export type CityPageInput = z.output<typeof cityPageInput>;

/** The `seo` block of a service page (`service:<slug>`, P8-T07): the texts "" = the service's own; imageId "" = the site default. */
export const serviceSeoData = z
  .object({
    titleEn: trimmed(SEO_TITLE_MAX),
    titleHi: trimmed(SEO_TITLE_MAX),
    descriptionEn: trimmed(SEO_DESCRIPTION_MAX),
    descriptionHi: trimmed(SEO_DESCRIPTION_MAX),
    imageId: z.union([z.literal(""), uuid]),
  })
  .strict();
export type ServiceSeoData = z.output<typeof serviceSeoData>;
