import type { PageContent } from "@/lib/db/schema/cms";
import type { CmsPageType } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import type { Actor } from "@/lib/auth/actor";
import { staffOf } from "@/lib/auth/permissions";
import type { Locale } from "@/lib/i18n/config";
import { isPageSlug } from "./tags";
import { checkTemplate, placeholders, type TokenValues } from "./tokens";

/*
 * Content pages (AC-T11, 09 §7.3): the six fixed pages with their code defaults, the rules for a
 * custom page's slug, and the checks before a page is published.
 */

export const FIXED_PAGES = [
  { slug: "about", type: "info", key: "about" },
  { slug: "contact", type: "info", key: "contact" },
  { slug: "privacy", type: "legal", key: "privacy" },
  { slug: "terms", type: "legal", key: "terms" },
  { slug: "refund-policy", type: "legal", key: "refundPolicy" },
  { slug: "partner-terms", type: "legal", key: "partnerTerms" },
] as const satisfies readonly { slug: string; type: CmsPageType; key: keyof Messages["cmsPages"] }[];

export type FixedPage = (typeof FIXED_PAGES)[number];

/** The page re-consent for which only partners are asked (09 §7.3). */
export const PARTNER_TERMS = "partner-terms";

/**
 * Every route under `/{locale}` that isn't a content page: a custom page may not take one of
 * these slugs (pages.test.ts compares the list with the `app/[locale]` folders).
 */
export const RESERVED_SLUGS = ["admin", "app", "become-a-partner", "dev", "faq", "login", "offline", "partner", "services", "plans", "track", "api", "delete-account", "account-deleted"] as const;

export const SEO_TITLE_MAX = 60;
export const SEO_DESCRIPTION_MAX = 160;

export function fixedPage(slug: string): FixedPage | undefined {
  return FIXED_PAGES.find((p) => p.slug === slug);
}

/** Why a new custom page can't have this slug, or null when it can. */
export function slugProblem(slug: string): "slug" | "taken" | null {
  if (!isPageSlug(slug)) return "slug";
  if (fixedPage(slug) || (RESERVED_SLUGS as readonly string[]).includes(slug)) return "taken";
  return null;
}

/** A fixed page's default content in both languages (from messages); null for a custom page. */
export function pageDefaults(slug: string, en: Messages, hi: Messages): PageContent | null {
  const page = fixedPage(slug);
  if (!page) return null;
  return { titleEn: en.cmsPages[page.key].title, titleHi: hi.cmsPages[page.key].title, bodyEn: en.cmsPages[page.key].body, bodyHi: hi.cmsPages[page.key].body };
}

/** A fixed page's default in one language, for the public site before its first publish. */
export function pageDefault(slug: string, t: Messages): { title: string; body: string } | null {
  const page = fixedPage(slug);
  return page ? { title: t.cmsPages[page.key].title, body: t.cmsPages[page.key].body } : null;
}

const filled = (v: string | undefined) => Boolean(v?.trim());

/**
 * Checked before a page is published (09 §7.2): title and body in both languages, SEO title and
 * description within what search results show. Answers the fields to fix.
 */
export function pageProblems(c: PageContent): string[] {
  const problems: string[] = [];
  for (const field of ["title", "body"] as const) {
    for (const lang of ["En", "Hi"] as const) if (!filled(c[`${field}${lang}`])) problems.push(`${field}${lang}`);
  }
  for (const lang of ["En", "Hi"] as const) {
    if ((c[`seoTitle${lang}`]?.trim().length ?? 0) > SEO_TITLE_MAX) problems.push(`seoTitle${lang}`);
    if ((c[`seoDescription${lang}`]?.trim().length ?? 0) > SEO_DESCRIPTION_MAX) problems.push(`seoDescription${lang}`);
  }
  return problems;
}

/** Placeholder problems a super_admin may publish over on staging (09 §7.8); token errors never. */
export const PLACEHOLDER_PROBLEMS = ["placeholdersEn", "placeholdersHi"] as const;

/**
 * The placeholder guard (AC-T24, 09 §7.8): `tokens<Lang>` when the body has an unknown token or a
 * broken `{{#if}}`, `placeholders<Lang>` when the title or the body (tokens filled in, a missing
 * value as `[OWNER: …]`) still has a placeholder.
 */
export function guardProblems(c: PageContent, values: Record<Locale, TokenValues>): string[] {
  const problems: string[] = [];
  for (const [locale, lang] of [["en", "En"], ["hi", "Hi"]] as const) {
    const check = checkTemplate(c[`body${lang}`], values[locale]);
    if (check.errors.length) problems.push(`tokens${lang}`);
    if (check.placeholders.length || placeholders(c[`title${lang}`]).length) problems.push(`placeholders${lang}`);
  }
  return problems;
}

/** How many placeholders and token errors a page has (Pages list, dashboard). */
export function attentionCount(c: PageContent, values: Record<Locale, TokenValues>): number {
  let count = 0;
  for (const [locale, lang] of [["en", "En"], ["hi", "Hi"]] as const) {
    const check = checkTemplate(c[`body${lang}`], values[locale]);
    count += check.errors.length + check.placeholders.length + placeholders(c[`title${lang}`]).length;
  }
  return count;
}

/** "Publish anyway" over placeholders: a super_admin, on a server with `CMS_ALLOW_PLACEHOLDERS=on` (staging only, guides/07). */
export function canOverridePlaceholders(actor: Actor, env: Record<string, string | undefined> = process.env): boolean {
  return env.CMS_ALLOW_PLACEHOLDERS?.trim() === "on" && staffOf(actor)?.role === "super_admin";
}

