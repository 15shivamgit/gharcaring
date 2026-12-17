import { z } from "zod";
import type { Locale } from "@/lib/i18n/config";
import { bannerHref, bannerText, isBannerLink } from "./banners";
import { checkTemplate, type TokenValues } from "./tokens";
import type { AnnouncementLineView } from "./announcement-view";

/*
 * Announcement bar (AC-T22, 09 §7.13 "How AC-T22 builds it"): a thin strip above the website's
 * header with up to 5 rotating lines — the staff's own lines (en/hi, live tokens, optional link)
 * and derived lines whose text is fixed (messages/*.json) and filled from today's values, so they
 * can't contradict the settings. One `cms_settings` row, key `announcement`.
 */

export const ANNOUNCEMENT_KEY = "announcement";
export const ANNOUNCE_LINE_MAX = 100;
export const ANNOUNCE_LINES_MAX = 5;
/** Next line after this long (never with reduced motion; paused on hover / focus or by Pause). */
export { ANNOUNCE_INTERVAL_MS } from "./announcement-view";
export const DERIVED_LINES = ["cities", "fee"] as const;
export type DerivedLine = (typeof DERIVED_LINES)[number];

const text = z
  .string()
  .transform((s) => s.trim())
  .pipe(z.string().max(ANNOUNCE_LINE_MAX, "tooLong"));

const lineSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    en: text,
    hi: text,
    link: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().refine((s) => s === "" || isBannerLink(s), "link"))
      .transform((s) => (s === "" ? null : s))
      .or(z.null()),
  })
  .strict();

export const announcementSchema = z
  .object({
    lines: z
      .array(lineSchema)
      .max(ANNOUNCE_LINES_MAX)
      .refine((a) => new Set(a.map((l) => l.id)).size === a.length, "duplicate"),
    derived: z
      .array(z.enum(DERIVED_LINES))
      .refine((a) => new Set(a).size === a.length, "duplicate"),
  })
  .strict()
  .refine((a) => a.lines.length + a.derived.length <= ANNOUNCE_LINES_MAX, { path: ["lines"], message: "tooMany" });

export type Announcement = z.output<typeof announcementSchema>;
export type AnnouncementLine = Announcement["lines"][number];
export const EMPTY_ANNOUNCEMENT: Announcement = { lines: [], derived: [] };

/** A stored value, or no bar when it is missing or no longer valid. */
export function parseAnnouncement(value: unknown): Announcement {
  const r = announcementSchema.safeParse(value);
  return r.success ? r.data : EMPTY_ANNOUNCEMENT;
}

/** The derived lines' fixed texts, from messages/*.json (`announcement.derived`). */
export type DerivedTemplates = Record<DerivedLine, { en: string; hi: string }>;

const LANGS = [
  ["en", "En"],
  ["hi", "Hi"],
] as const;

/** What stops a save (CONTENT_INCOMPLETE): each own line in both languages, its tokens and placeholders. */
export function announcementProblems(a: Announcement, values: Record<Locale, TokenValues>): string[] {
  const problems: string[] = [];
  a.lines.forEach((line, i) => {
    for (const [locale, lang] of LANGS) {
      if (line[locale] === "") {
        problems.push(`lines.${i}.${locale}`);
        continue;
      }
      const check = checkTemplate(line[locale], values[locale]);
      if (check.errors.length) problems.push(`lines.${i}.tokens${lang}`);
      if (check.placeholders.length) problems.push(`lines.${i}.placeholders${lang}`);
    }
  });
  return problems;
}

/** One line as the page gets it: plain text with today's values; `key` is stable for React. */
export type { AnnouncementLineView } from "./announcement-view";

/**
 * The bar's lines in one language: own lines, then the derived ones switched on. A derived line
 * whose value isn't known yet (e.g. no active city) is left out rather than shown half-filled.
 */
export function announcementView(a: Announcement, templates: DerivedTemplates, values: TokenValues, locale: Locale): AnnouncementLineView[] {
  const own = a.lines.map((line) => {
    const link = bannerHref(line.link, locale);
    return { key: line.id, text: bannerText(line[locale], values), href: link?.href ?? null, external: link?.external ?? false };
  });
  const derived = a.derived
    .filter((name) => checkTemplate(templates[name][locale], values).placeholders.length === 0)
    .map((name) => ({ key: `derived-${name}`, text: bannerText(templates[name][locale], values), href: null, external: false }));
  return [...own, ...derived].filter((l) => l.text !== "");
}
