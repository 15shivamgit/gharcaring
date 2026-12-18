import { sql } from "drizzle-orm";
import { boolean, check, date, datetime, index, int, json, mysqlEnum, mysqlTable, primaryKey, smallint, tinyint, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import { bannerAudiences, bannerPlaces, bannerStyles, cmsPageTypes, cmsStatuses, popupAudiences, popupTriggers } from "./enums";
import { files } from "./files";
import { profiles } from "./profiles";
import { serviceCategories } from "./catalog";
import { reviews } from "./reviews";
import type { MenuContent } from "@/lib/cms/menus";
import type { CityPageAreas, CityPageSeo } from "@/lib/cms/city-pages";

const dt = (name: string) => datetime(name, { mode: "date", fsp: 3 });

/*
 * Website CMS foundation (AC-T09, 09 §7 / §8). Blocks and pages keep their whole content in
 * `draft` and `published` JSON; public pages read published content only (lib/data/cms.ts),
 * Draft Mode reads drafts. Publishing copies draft → published and adds a version row.
 */

/** Site-wide CMS values (contact, footer, default SEO…; the form comes with AC-T10). Public read. */
export const cmsSettings = mysqlTable("cms_settings", {
  key: asciiVarchar("key", { length: 64 }).primaryKey(),
  value: json("value").$type<unknown>().notNull(),
  updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
  updatedAt: updatedAt(),
});

/** A block's content: its place and visibility on the page are drafted and published with it. */
export type BlockContent = { sort: number; visible: boolean; data: Record<string, unknown> };

export const cmsBlocks = mysqlTable(
  "cms_blocks",
  {
    id: uuidColumn("id").primaryKey(),
    // `home` or `service:<slug>`.
    page: asciiVarchar("page", { length: 80 }).notNull(),
    // `hero`, `how_it_works`, …
    type: asciiVarchar("type", { length: 40 }).notNull(),
    draft: json("draft").$type<BlockContent>().notNull(),
    published: json("published").$type<BlockContent>(),
    status: mysqlEnum("status", cmsStatuses).notNull().default("draft"),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    publishedAt: dt("published_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("cms_blocks_page_type_uq").on(t.page, t.type)],
);
export type CmsBlock = typeof cmsBlocks.$inferSelect;

export const cmsBlockVersions = mysqlTable(
  "cms_block_versions",
  {
    id: uuidColumn("id").primaryKey(),
    blockId: uuidColumn("block_id")
      .notNull()
      .references(() => cmsBlocks.id, { onDelete: "restrict" }),
    data: json("data").$type<BlockContent>().notNull(),
    publishedBy: uuidColumn("published_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    publishedAt: dt("published_at").notNull(),
    note: varchar("note", { length: 200 }),
  },
  (t) => [index("cms_block_versions_block_idx").on(t.blockId, t.publishedAt)],
);

/** A page's content in both languages. */
export type PageContent = {
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  seoTitleEn?: string;
  seoTitleHi?: string;
  seoDescriptionEn?: string;
  seoDescriptionHi?: string;
};

export const cmsPages = mysqlTable("cms_pages", {
  id: uuidColumn("id").primaryKey(),
  slug: asciiVarchar("slug", { length: 80 }).notNull().unique(),
  type: mysqlEnum("type", cmsPageTypes).notNull().default("info"),
  draft: json("draft").$type<PageContent>().notNull(),
  published: json("published").$type<PageContent>(),
  status: mysqlEnum("status", cmsStatuses).notNull().default("draft"),
  publishAt: dt("publish_at"),
  requiresReconsent: boolean("requires_reconsent").notNull().default(false),
  /** Who scheduled `publish_at` and their note: the cron publishes in their name (AC-T11). */
  scheduledBy: uuidColumn("scheduled_by").references(() => profiles.id, { onDelete: "restrict" }),
  scheduledNote: varchar("scheduled_note", { length: 200 }),
  updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
  updatedAt: updatedAt(),
  publishedAt: dt("published_at"),
  createdAt: createdAt(),
});
export type CmsPage = typeof cmsPages.$inferSelect;

export const cmsPageVersions = mysqlTable(
  "cms_page_versions",
  {
    id: uuidColumn("id").primaryKey(),
    pageId: uuidColumn("page_id")
      .notNull()
      .references(() => cmsPages.id, { onDelete: "restrict" }),
    data: json("data").$type<PageContent>().notNull(),
    publishedBy: uuidColumn("published_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    publishedAt: dt("published_at").notNull(),
    note: varchar("note", { length: 200 }),
    /** Users were asked to re-accept with this version (AC-T11). */
    reconsent: boolean("reconsent").notNull().default(false),
    /** "Legal reviewed on <date> by <name>" (AC-T24): the reviewer (often outside GharCare), the day, and who recorded it. */
    reviewedByName: varchar("reviewed_by_name", { length: 120 }),
    reviewedOn: date("reviewed_on", { mode: "string" }),
    reviewedMarkedBy: uuidColumn("reviewed_marked_by").references(() => profiles.id, { onDelete: "restrict" }),
  },
  (t) => [index("cms_page_versions_page_idx").on(t.pageId, t.publishedAt)],
);

/** Site images (09 §7.1): the bytes are a `files` row of kind `cms_media`, served by /api/files/{id}. */
export const mediaAssets = mysqlTable(
  "media_assets",
  {
    fileId: uuidColumn("file_id")
      .primaryKey()
      .references(() => files.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 120 }).notNull(),
    width: smallint("width", { unsigned: true }).notNull(),
    height: smallint("height", { unsigned: true }).notNull(),
    altEn: varchar("alt_en", { length: 200 }).notNull().default(""),
    altHi: varchar("alt_hi", { length: 200 }).notNull().default(""),
    uploadedBy: uuidColumn("uploaded_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [index("media_assets_created_idx").on(t.createdAt)],
);
export type MediaAsset = typeof mediaAssets.$inferSelect;

/** Where an FAQ shows (AC-T12): the FAQ page, the home page's FAQ preview, service pages. */
export type FaqPlace = "faq" | "home" | "service";

/**
 * FAQs (AC-T12, 09 §7.3 "How AC-T12 builds it"). Not published = the draft; a published row is
 * live. Answers are Markdown with live tokens (§7.8).
 */
export const cmsFaqs = mysqlTable(
  "cms_faqs",
  {
    id: uuidColumn("id").primaryKey(),
    category: asciiVarchar("category", { length: 20 }).notNull(),
    qEn: varchar("q_en", { length: 200 }).notNull().default(""),
    qHi: varchar("q_hi", { length: 200 }).notNull().default(""),
    aEn: varchar("a_en", { length: 1500 }).notNull().default(""),
    aHi: varchar("a_hi", { length: 1500 }).notNull().default(""),
    showOn: json("show_on").$type<FaqPlace[]>().notNull(),
    // null = every service page (when it shows on service pages).
    serviceId: uuidColumn("service_id").references(() => serviceCategories.id, { onDelete: "restrict" }),
    sort: int("sort").notNull().default(0),
    isPublished: boolean("is_published").notNull().default(false),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [index("cms_faqs_category_sort_idx").on(t.category, t.sort)],
);
export type CmsFaq = typeof cmsFaqs.$inferSelect;

/** Testimonials (AC-T12): only consented entries are published; a linked review gives the rating. */
export const cmsTestimonials = mysqlTable(
  "cms_testimonials",
  {
    id: uuidColumn("id").primaryKey(),
    name: varchar("name", { length: 60 }).notNull().default(""),
    // A key from lib/catalog/cities.ts, shown in the page's language.
    city: asciiVarchar("city", { length: 40 }),
    textEn: varchar("text_en", { length: 400 }).notNull().default(""),
    textHi: varchar("text_hi", { length: 400 }).notNull().default(""),
    rating: tinyint("rating", { unsigned: true }).notNull().default(5),
    photoAssetId: uuidColumn("photo_asset_id").references(() => mediaAssets.fileId, { onDelete: "restrict" }),
    reviewId: uuidColumn("review_id").references(() => reviews.bookingId, { onDelete: "restrict" }),
    consent: boolean("consent").notNull().default(false),
    isPublished: boolean("is_published").notNull().default(false),
    sort: int("sort").notNull().default(0),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [index("cms_testimonials_sort_idx").on(t.sort), check("cms_testimonials_rating_range", sql.raw("`rating` BETWEEN 1 AND 5"))],
);
export type CmsTestimonial = typeof cmsTestimonials.$inferSelect;

/**
 * Banners & announcements (AC-T13, 09 §7.3 "How AC-T13 builds it"). An unpublished row is the
 * draft; a published one shows in its placement while `starts_at ≤ now < ends_at`.
 */
export const cmsBanners = mysqlTable(
  "cms_banners",
  {
    id: uuidColumn("id").primaryKey(),
    placement: mysqlEnum("placement", bannerPlaces).notNull(),
    messageEn: varchar("message_en", { length: 160 }).notNull().default(""),
    messageHi: varchar("message_hi", { length: 160 }).notNull().default(""),
    // "/services/…" on this site (the visitor's language is added) or an https:// link.
    link: varchar("link", { length: 300 }),
    style: mysqlEnum("style", bannerStyles).notNull().default("info"),
    // Follows the placement (site_top → all, partner_home → partners, else customers); kept for reports.
    audience: mysqlEnum("audience", bannerAudiences).notNull(),
    // City keys from lib/catalog/cities.ts; empty = every city.
    cities: json("cities").$type<string[]>().notNull(),
    startsAt: dt("starts_at"),
    endsAt: dt("ends_at"),
    priority: tinyint("priority", { unsigned: true }).notNull().default(5),
    isPublished: boolean("is_published").notNull().default(false),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [index("cms_banners_placement_idx").on(t.placement, t.isPublished), check("cms_banners_priority_range", sql.raw("`priority` BETWEEN 1 AND 9"))],
);
export type CmsBanner = typeof cmsBanners.$inferSelect;

/**
 * Home hero slides (AC-T18, 09 §7.3 "How AC-T18 builds it"). An unpublished row is the draft; the
 * page shows the first 4 published slides (by `sort`) while `starts_at ≤ now < ends_at`. Alt texts
 * come from the media library.
 */
export const cmsHeroSlides = mysqlTable(
  "cms_hero_slides",
  {
    id: uuidColumn("id").primaryKey(),
    titleEn: varchar("title_en", { length: 80 }).notNull().default(""),
    titleHi: varchar("title_hi", { length: 80 }).notNull().default(""),
    subtitleEn: varchar("subtitle_en", { length: 160 }).notNull().default(""),
    subtitleHi: varchar("subtitle_hi", { length: 160 }).notNull().default(""),
    ctaLabelEn: varchar("cta_label_en", { length: 30 }).notNull().default(""),
    ctaLabelHi: varchar("cta_label_hi", { length: 30 }).notNull().default(""),
    // A site path ("/services/ac-repair", the locale is added) or an https:// address; null = the services list.
    link: varchar("link", { length: 300 }),
    desktopAssetId: uuidColumn("desktop_asset_id").references(() => mediaAssets.fileId, { onDelete: "restrict" }),
    mobileAssetId: uuidColumn("mobile_asset_id").references(() => mediaAssets.fileId, { onDelete: "restrict" }),
    sort: int("sort").notNull().default(0),
    startsAt: dt("starts_at"),
    endsAt: dt("ends_at"),
    isPublished: boolean("is_published").notNull().default(false),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [index("cms_hero_slides_sort_idx").on(t.sort)],
);
export type CmsHeroSlide = typeof cmsHeroSlides.$inferSelect;

/**
 * Header and footer menus (AC-T19, 09 §7.10): one row per menu (`header`, `footer_col_1`…), its
 * title and items in `draft` / `published` JSON. No row or no published copy: the code default.
 */
export const cmsMenus = mysqlTable("cms_menus", {
  key: asciiVarchar("key", { length: 32 }).primaryKey(),
  draft: json("draft").$type<MenuContent>().notNull(),
  published: json("published").$type<MenuContent>(),
  updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
  updatedAt: updatedAt(),
  publishedAt: dt("published_at"),
});
export type CmsMenu = typeof cmsMenus.$inferSelect;

/**
 * Popups (AC-T22, 09 §7.12 "How AC-T22 builds it"). An unpublished row is the draft; at most one
 * published popup per audience may be live at a time (checked on publish). The audience decides
 * where it can appear (an allow-list of screens); the picture's alt text comes from the media library.
 */
export const cmsPopups = mysqlTable(
  "cms_popups",
  {
    id: uuidColumn("id").primaryKey(),
    audience: mysqlEnum("audience", popupAudiences).notNull(),
    // City keys from lib/catalog/cities.ts (customers only); empty = every city.
    cities: json("cities").$type<string[]>().notNull(),
    titleEn: varchar("title_en", { length: 60 }).notNull().default(""),
    titleHi: varchar("title_hi", { length: 60 }).notNull().default(""),
    bodyEn: varchar("body_en", { length: 240 }).notNull().default(""),
    bodyHi: varchar("body_hi", { length: 240 }).notNull().default(""),
    imageAssetId: uuidColumn("image_asset_id").references(() => mediaAssets.fileId, { onDelete: "restrict" }),
    ctaLabelEn: varchar("cta_label_en", { length: 30 }).notNull().default(""),
    ctaLabelHi: varchar("cta_label_hi", { length: 30 }).notNull().default(""),
    // "/services/…" on this site (the visitor's language is added) or an https:// link; null = no button.
    link: varchar("link", { length: 300 }),
    trigger: mysqlEnum("trigger", popupTriggers).notNull().default("delay"),
    startsAt: dt("starts_at"),
    endsAt: dt("ends_at"),
    isPublished: boolean("is_published").notNull().default(false),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [index("cms_popups_audience_idx").on(t.audience, t.isPublished)],
);
export type CmsPopup = typeof cmsPopups.$inferSelect;


/**
 * City × service landing pages (P8-T07 + AC-T14, 09 §7.3): the local intro, areas and SEO texts of
 * `/{locale}/{city}/{service}`. A row that is not published is the draft; no row = code defaults.
 */
export const cmsCityServiceContent = mysqlTable(
  "cms_city_service_content",
  {
    // A key from lib/catalog/cities.ts.
    city: asciiVarchar("city", { length: 40 }).notNull(),
    serviceId: uuidColumn("service_id")
      .notNull()
      .references(() => serviceCategories.id, { onDelete: "restrict" }),
    introEn: varchar("intro_en", { length: 1000 }).notNull().default(""),
    introHi: varchar("intro_hi", { length: 1000 }).notNull().default(""),
    areas: json("areas").$type<CityPageAreas>().notNull(),
    seo: json("seo").$type<CityPageSeo>().notNull(),
    isPublished: boolean("is_published").notNull().default(false),
    updatedBy: uuidColumn("updated_by").references(() => profiles.id, { onDelete: "restrict" }),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.city, t.serviceId] }), index("cms_city_service_content_service_idx").on(t.serviceId)],
);
export type CmsCityServiceContent = typeof cmsCityServiceContent.$inferSelect;
