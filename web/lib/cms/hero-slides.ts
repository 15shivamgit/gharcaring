import type { Locale } from "@/lib/i18n/config";
import { bannerHref, bannerState, bannerText, type BannerState } from "./banners";
import { checkTemplate, type TokenValues } from "./tokens";

/*
 * Home hero slides (AC-T18, 09 §7.3 "How AC-T18 builds it"): the limits, the publish checks, which
 * slides a page shows and in what form. Live / scheduled / ended follow the banners' rules.
 */

export const SLIDE_TITLE_MAX = 80;
export const SLIDE_SUBTITLE_MAX = 160;
export const SLIDE_CTA_MAX = 30;
/** The page shows at most this many live slides, in the list's order. */
export const HERO_SLIDES_SHOWN = 4;
/** Autoplay step (never with reduced motion; paused on hover / focus or by the Pause button). */
export const SLIDE_INTERVAL_MS = 7_000;
/** Phones narrower than this get the mobile image. */
export const SLIDE_MOBILE_MAX_PX = 639;

export type SlideState = BannerState;
export const slideState = bannerState;

/** Width, height and alt texts of a media-library image. */
export type SlideMedia = { width: number; height: number; altEn: string; altHi: string };

export type SlideRow = {
  id: string;
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  ctaLabelEn: string;
  ctaLabelHi: string;
  link: string | null;
  desktopAssetId: string | null;
  mobileAssetId: string | null;
  sort: number;
  startsAt: Date | null;
  endsAt: Date | null;
  isPublished: boolean;
  updatedAt: Date;
};

export type SlideContent = Pick<
  SlideRow,
  "titleEn" | "titleHi" | "subtitleEn" | "subtitleHi" | "ctaLabelEn" | "ctaLabelHi" | "desktopAssetId" | "mobileAssetId" | "startsAt" | "endsAt"
>;

const LANGS = [
  ["en", "En"],
  ["hi", "Hi"],
] as const;

/**
 * What stops a publish (CONTENT_INCOMPLETE): texts in both languages, tokens, a desktop image with alt
 * texts in both languages (the picture's one alt text, also on phones), a sensible window.
 */
export function slideProblems(c: SlideContent, media: ReadonlyMap<string, SlideMedia>, values: Record<Locale, TokenValues>, now: Date): string[] {
  const problems: string[] = [];
  for (const [, lang] of LANGS) {
    if (c[`title${lang}`].trim() === "") problems.push(`title${lang}`);
    if (c[`ctaLabel${lang}`].trim() === "") problems.push(`cta${lang}`);
  }
  if ((c.subtitleEn.trim() === "") !== (c.subtitleHi.trim() === "")) problems.push("subtitle");
  for (const [locale, lang] of LANGS) {
    const checks = [c[`title${lang}`], c[`subtitle${lang}`], c[`ctaLabel${lang}`]].map((text) => checkTemplate(text, values[locale]));
    if (checks.some((x) => x.errors.length)) problems.push(`tokens${lang}`);
    if (checks.some((x) => x.placeholders.length)) problems.push(`placeholders${lang}`);
  }
  const desktop = c.desktopAssetId ? media.get(c.desktopAssetId) : undefined;
  if (!desktop) problems.push("desktopImage");
  else if (!desktop.altEn.trim() || !desktop.altHi.trim()) problems.push("desktopAlt");
  const ends = c.endsAt?.getTime();
  if (ends !== undefined && (ends <= now.getTime() || (c.startsAt && ends <= c.startsAt.getTime()))) problems.push("window");
  return problems;
}

/** The slides a page shows: live, in the list's order, at most four. In Draft Mode, drafts too (not ended ones). */
export function shownSlides<T extends SlideRow>(rows: T[], now: Date, { drafts = false }: { drafts?: boolean } = {}): T[] {
  return rows
    .filter((s) => {
      const state = slideState(s, now);
      return state === "live" || (drafts && state !== "ended");
    })
    .sort((a, b) => a.sort - b.sort)
    .slice(0, HERO_SLIDES_SHOWN);
}

/** The live slides past the first four (listed as "Not shown" in the editor). */
export function hiddenLiveSlideIds(rows: SlideRow[], now: Date): Set<string> {
  const shown = new Set(shownSlides(rows, now).map((s) => s.id));
  return new Set(rows.filter((s) => slideState(s, now) === "live" && !shown.has(s.id)).map((s) => s.id));
}

export type SlideImage = { id: string; width: number; height: number; alt: string };

/** A slide as the page gets it: one language, tokens filled, the images with their size and alt text. */
export type SlideView = {
  id: string;
  title: string;
  subtitle: string;
  cta: string;
  href: string;
  external: boolean;
  desktop: SlideImage;
  mobile: SlideImage | null;
};

function image(id: string | null, media: ReadonlyMap<string, SlideMedia>, locale: Locale): SlideImage | null {
  const m = id ? media.get(id) : undefined;
  if (!id || !m) return null;
  return { id, width: m.width, height: m.height, alt: (locale === "hi" && m.altHi) || m.altEn };
}

/** Null when the desktop image is missing (a slide can't show without it). */
export function slideView(s: SlideRow, media: ReadonlyMap<string, SlideMedia>, values: TokenValues, locale: Locale): SlideView | null {
  const desktop = image(s.desktopAssetId, media, locale);
  if (!desktop) return null;
  const lang = locale === "hi" ? "Hi" : "En";
  const link = bannerHref(s.link, locale);
  return {
    id: s.id,
    title: bannerText(s[`title${lang}`], values),
    subtitle: bannerText(s[`subtitle${lang}`], values),
    cta: bannerText(s[`ctaLabel${lang}`], values),
    href: link?.href ?? `/${locale}#services`,
    external: link?.external ?? false,
    desktop,
    mobile: image(s.mobileAssetId, media, locale),
  };
}
