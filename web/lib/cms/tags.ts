/*
 * CMS cache tags and keys (AC-T09, 09 §7.3). Publishing a page's blocks expires only that page's
 * tag; a page's content only its own.
 */

export const CMS_SETTINGS_TAG = "cms:settings";

/** Carried by cached content that shows site images (their size and alt text): expired when one changes. */
export const CMS_MEDIA_TAG = "cms:media";

/** The list of published custom pages (sitemap, static params): expired when one is published. */
export const CMS_PAGES_TAG = "cms:pages";

/** Published FAQs and testimonials (AC-T12): expired when a live one changes. */
export const CMS_FAQS_TAG = "cms:faqs";
export const CMS_TESTIMONIALS_TAG = "cms:testimonials";
/** Banners, all placements (AC-T13). */
export const CMS_BANNERS_TAG = "cms:banners";
/** Home hero slides (AC-T18): the cached slides of both languages. */
export const CMS_HERO_SLIDES_TAG = "cms:hero-slides";
/** Header and footer menus (AC-T19): expired when one is published. */
export const CMS_MENUS_TAG = "cms:menus";

/** The re-consent versions (AC-T11): expired when a legal page is published with re-accept. */
export const CMS_CONSENT_TAG = "cms:consent";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BLOCK_PAGE = /^(?:home|service:[a-z0-9]+(?:-[a-z0-9]+)*)$/;
const BLOCK_TYPE = /^[a-z][a-z0-9_]*$/;

/** The tag of a page's blocks: `cms:home`, `cms:service:ac-repair`. */
export const blockTag = (page: string) => `cms:${page}`;

/** The tag of a content page: `cms:page:privacy`. */
export const pageTag = (slug: string) => `cms:page:${slug}`;

/** `home` or `service:<slug>`. */
export function isBlockPage(value: unknown): value is string {
  return typeof value === "string" && value.length <= 80 && BLOCK_PAGE.test(value);
}

/** `hero`, `how_it_works`… */
export function isBlockType(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && BLOCK_TYPE.test(value);
}

/** `privacy`, `terms-of-use`… */
export function isPageSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= 80 && SLUG.test(value);
}
/** The theme (AC-T20): preset, accent, logo and app icon, read by the root layout. */
export const CMS_THEME_TAG = "cms:theme";
/** The announcement bar (AC-T22). */
export const CMS_ANNOUNCEMENT_TAG = "cms:announcement";
/** Popups (AC-T22). */
export const CMS_POPUPS_TAG = "cms:popups";
/** City × service pages (P8-T07): their content and the published list (sitemap). */
export const CMS_CITY_PAGES_TAG = "cms:city-pages";
