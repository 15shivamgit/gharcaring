import type { Locale } from "@/lib/i18n/config";
import { popupAudiences, popupTriggers, type PopupAudience, type PopupTrigger } from "@/lib/db/schema/enums";
import { bannerHref, bannerState, bannerText, type BannerState } from "./banners";
import { checkTemplate, type TokenValues } from "./tokens";

/*
 * Popups (AC-T22, 09 §7.12 "How AC-T22 builds it"): the limits, where each audience may see one
 * (an allow-list of screens), the publish checks (one live per audience), and what a page gets.
 * Live / scheduled / ended follow the banners' rules.
 */

export const POPUP_AUDIENCES = popupAudiences;
export const POPUP_TRIGGERS = popupTriggers;
export type { PopupAudience, PopupTrigger };
export const POPUP_TITLE_MAX = 60;
export const POPUP_BODY_MAX = 240;
export const POPUP_CTA_MAX = 30;
/** `delay`: shown this long after the page loaded. */
export const POPUP_DELAY_MS = 10_000;
/** `scroll`: shown once the visitor has scrolled this share of the page. */
export const POPUP_SCROLL_SHARE = 0.5;

export type PopupState = BannerState;
export const popupState = bannerState;

/** Website visitors aren't signed in, so only customer popups can be limited to cities. */
export const audienceHasCities = (audience: PopupAudience) => audience === "customers";

/** Pages that are never a popup's place, whatever the audience (sign-in, apps, booking status…). */
const NOT_WEBSITE = /^\/(app|partner|admin|login|track|dev|offline|api)(\/|$)/;

/**
 * Whether a popup of this audience may show on this path (with or without the locale): website
 * visitors on the website's own pages (not tracking), customers only on the app's home. Booking,
 * payment, login, partner and admin screens are never on the list.
 */
export function popupAllowed(audience: PopupAudience, pathname: string): boolean {
  const path = pathname.replace(/^\/(en|hi)(?=\/|$)/, "").replace(/\/+$/, "") || "/";
  return audience === "customers" ? path === "/app" : !NOT_WEBSITE.test(path);
}

export type PopupRow = {
  id: string;
  audience: PopupAudience;
  cities: string[];
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  imageAssetId: string | null;
  ctaLabelEn: string;
  ctaLabelHi: string;
  link: string | null;
  trigger: PopupTrigger;
  startsAt: Date | null;
  endsAt: Date | null;
  isPublished: boolean;
  updatedAt: Date;
};

/** Width, height and alt texts of a media-library picture. */
export type PopupMedia = { width: number; height: number; altEn: string; altHi: string };

export type PopupContent = Pick<
  PopupRow,
  "id" | "audience" | "titleEn" | "titleHi" | "bodyEn" | "bodyHi" | "imageAssetId" | "ctaLabelEn" | "ctaLabelHi" | "link" | "startsAt" | "endsAt"
>;

const LANGS = [
  ["en", "En"],
  ["hi", "Hi"],
] as const;

type Window = Pick<PopupRow, "startsAt" | "endsAt">;

/** Two windows share a moment (an empty start = open since publishing, an empty end = open). */
export function windowsOverlap(a: Window, b: Window): boolean {
  const start = (w: Window) => w.startsAt?.getTime() ?? -Infinity;
  const end = (w: Window) => w.endsAt?.getTime() ?? Infinity;
  return start(a) < end(b) && start(b) < end(a);
}

/**
 * What stops a publish (CONTENT_INCOMPLETE): title and text in both languages, a button label in
 * both languages exactly when there is a link, tokens and placeholders, the picture's alt texts, a
 * sensible window, and no other published popup of the same audience live at the same time.
 */
export function popupProblems(
  c: PopupContent,
  others: readonly PopupRow[],
  media: ReadonlyMap<string, PopupMedia>,
  values: Record<Locale, TokenValues>,
  now: Date,
): string[] {
  const problems: string[] = [];
  for (const [, lang] of LANGS) {
    if (c[`title${lang}`] === "") problems.push(`title${lang}`);
    if (c[`body${lang}`] === "") problems.push(`body${lang}`);
    if ((c[`ctaLabel${lang}`] === "") !== (c.link === null)) problems.push(`cta${lang}`);
  }
  for (const [locale, lang] of LANGS) {
    const checks = [c[`title${lang}`], c[`body${lang}`], c[`ctaLabel${lang}`]].map((t) => checkTemplate(t, values[locale]));
    if (checks.some((x) => x.errors.length)) problems.push(`tokens${lang}`);
    if (checks.some((x) => x.placeholders.length)) problems.push(`placeholders${lang}`);
  }
  if (c.imageAssetId) {
    const image = media.get(c.imageAssetId);
    if (!image || !image.altEn.trim() || !image.altHi.trim()) problems.push("imageAlt");
  }
  const ends = c.endsAt?.getTime();
  if (ends !== undefined && (ends <= now.getTime() || (c.startsAt && ends <= c.startsAt.getTime()))) problems.push("window");
  const clash = others.some(
    (o) => o.id !== c.id && o.audience === c.audience && o.isPublished && popupState(o, now) !== "ended" && windowsOverlap({ startsAt: c.startsAt ?? now, endsAt: c.endsAt }, o),
  );
  if (clash) problems.push("overlap");
  return problems;
}

/** The live popup of an audience: the latest start, then the latest change (normally there is one). */
export function livePopup<T extends PopupRow>(rows: T[], now: Date): T | null {
  return (
    rows
      .filter((p) => popupState(p, now) === "live")
      .sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0) || b.updatedAt.getTime() - a.updatedAt.getTime())[0] ?? null
  );
}

/** A popup as a page gets it: one language, tokens filled, the picture's size and alt text. */
export type PopupView = {
  id: string;
  audience: PopupAudience;
  cities: string[];
  trigger: PopupTrigger;
  title: string;
  body: string;
  image: { src: string; width: number; height: number; alt: string } | null;
  cta: { label: string; href: string; external: boolean } | null;
};

export function popupView(p: PopupRow, media: ReadonlyMap<string, PopupMedia>, values: TokenValues, locale: Locale): PopupView {
  const lang = locale === "hi" ? "Hi" : "En";
  const image = p.imageAssetId ? media.get(p.imageAssetId) : undefined;
  const link = bannerHref(p.link, locale);
  const label = bannerText(p[`ctaLabel${lang}`], values);
  return {
    id: p.id,
    audience: p.audience,
    cities: p.cities,
    trigger: p.trigger,
    title: bannerText(p[`title${lang}`], values),
    body: bannerText(p[`body${lang}`], values),
    image: image && p.imageAssetId ? { src: `/api/files/${p.imageAssetId}`, width: image.width, height: image.height, alt: locale === "hi" ? image.altHi : image.altEn } : null,
    cta: link && label ? { label, ...link } : null,
  };
}

/** The popup for one customer: an all-city popup, or one for their city. */
export function popupForCity(view: PopupView | null, city: string | null): PopupView | null {
  if (!view) return null;
  return view.cities.length === 0 || (city !== null && view.cities.includes(city)) ? view : null;
}
