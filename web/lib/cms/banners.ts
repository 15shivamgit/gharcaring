import type { Locale } from "@/lib/i18n/config";
import { bannerPlaces, bannerStyles, type BannerAudience, type BannerPlace, type BannerStyle } from "@/lib/db/schema/enums";
import { markdownText } from "./markdown";
import { checkTemplate, renderTemplate, type TokenValues } from "./tokens";

/*
 * Banners & announcements (AC-T13, 09 §7.3 "How AC-T13 builds it"): the placements, who each is
 * for, the state of a banner at a time, the publish checks, and what a page shows.
 */

export const BANNER_PLACES = bannerPlaces;
export const BANNER_STYLES = bannerStyles;
export type { BannerPlace, BannerStyle };
export const BANNER_MESSAGE_MAX = 160;
export const BANNER_LINK_MAX = 300;
export const BANNER_PRIORITY_MIN = 1;
export const BANNER_PRIORITY_MAX = 9;
/** Sent to the page per placement: the first one the visitor hasn't dismissed shows. */
export const BANNER_CANDIDATES = 3;
/** The public cache lives until the next start / end time, within these bounds (seconds). */
export const BANNER_CACHE_MIN = 60;
export const BANNER_CACHE_MAX = 3600;

/** The placement decides who sees a banner. */
export function audienceOf(place: BannerPlace): BannerAudience {
  return place === "site_top" ? "all" : place === "partner_home" ? "partners" : "customers";
}

/** Website visitors aren't signed in, so site-top banners can't be limited to cities. */
export const placeHasCities = (place: BannerPlace) => place !== "site_top";

export type BannerRow = {
  id: string;
  placement: BannerPlace;
  messageEn: string;
  messageHi: string;
  link: string | null;
  style: BannerStyle;
  cities: string[];
  startsAt: Date | null;
  endsAt: Date | null;
  priority: number;
  isPublished: boolean;
  updatedAt: Date;
};

export type BannerState = "live" | "scheduled" | "ended" | "draft";

export function bannerState(b: Pick<BannerRow, "isPublished" | "startsAt" | "endsAt">, now: Date): BannerState {
  if (!b.isPublished) return "draft";
  if (b.endsAt && b.endsAt.getTime() <= now.getTime()) return "ended";
  if (b.startsAt && b.startsAt.getTime() > now.getTime()) return "scheduled";
  return "live";
}

/** "/services/x" on this site (no "//", no spaces) or an https:// address. */
export function isBannerLink(link: string): boolean {
  if (link.length > BANNER_LINK_MAX || /\s/.test(link)) return false;
  if (link.startsWith("/")) return !link.startsWith("//") && !link.includes("\\");
  try {
    const url = new URL(link);
    return url.protocol === "https:" && url.hostname.includes(".");
  } catch {
    return false;
  }
}

/** Where the banner's link goes for this visitor: site addresses get their language. */
export function bannerHref(link: string | null, locale: Locale): { href: string; external: boolean } | null {
  if (!link) return null;
  if (link.startsWith("/")) return { href: `/${locale}${link === "/" ? "" : link}`, external: false };
  return { href: link, external: true };
}

export type BannerContent = { messageEn: string; messageHi: string; startsAt: Date | null; endsAt: Date | null };

/** What stops a publish (CONTENT_INCOMPLETE): both messages, tokens, placeholders, a sensible window. */
export function bannerProblems(c: BannerContent, values: Record<Locale, TokenValues>, now: Date): string[] {
  const problems: string[] = [];
  if (c.messageEn.trim() === "") problems.push("messageEn");
  if (c.messageHi.trim() === "") problems.push("messageHi");
  for (const [locale, lang] of [["en", "En"], ["hi", "Hi"]] as const) {
    const check = checkTemplate(c[`message${lang}`], values[locale]);
    if (check.errors.length) problems.push(`tokens${lang}`);
    if (check.placeholders.length) problems.push(`placeholders${lang}`);
  }
  const ends = c.endsAt?.getTime();
  if (ends !== undefined && (ends <= now.getTime() || (c.startsAt && ends <= c.startsAt.getTime()))) problems.push("window");
  return problems;
}

/** Live banners, best first: priority, then the latest start, then the latest change. */
export function liveBanners<T extends BannerRow>(rows: T[], now: Date): T[] {
  return rows
    .filter((b) => bannerState(b, now) === "live")
    .sort((a, b) => b.priority - a.priority || (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0) || b.updatedAt.getTime() - a.updatedAt.getTime());
}

/** Seconds until the next start or end time of a published banner (or hero slide), within the cache bounds. */
export function secondsToNextEdge(rows: Pick<BannerRow, "isPublished" | "startsAt" | "endsAt">[], now: Date): number {
  const t = now.getTime();
  const edges = rows
    .filter((b) => b.isPublished)
    .flatMap((b) => [b.startsAt?.getTime(), b.endsAt?.getTime()])
    .filter((e): e is number => e !== undefined && e > t);
  if (edges.length === 0) return BANNER_CACHE_MAX;
  const seconds = Math.ceil((Math.min(...edges) - t) / 1000);
  return Math.min(BANNER_CACHE_MAX, Math.max(BANNER_CACHE_MIN, seconds));
}

/** A message as plain text with today's values (token values come Markdown-escaped). */
export function bannerText(source: string, values: TokenValues): string {
  return markdownText(renderTemplate(source, values)).replace(/\s+/g, " ").trim();
}

/** A banner as a page gets it: one language, tokens filled. `key` changes when the banner does. */
export type BannerView = { id: string; key: string; placement: BannerPlace; style: BannerStyle; message: string; href: string | null; external: boolean; cities: string[] };

export function bannerView(b: BannerRow, values: TokenValues, locale: Locale): BannerView {
  const link = bannerHref(b.link, locale);
  return {
    id: b.id,
    key: `${b.id}:${b.updatedAt.getTime()}`,
    placement: b.placement,
    style: b.style,
    message: bannerText(locale === "hi" ? b.messageHi : b.messageEn, values),
    href: link?.href ?? null,
    external: link?.external ?? false,
    cities: b.cities,
  };
}

/** The candidates for one visitor: all-city banners, plus those for their city. */
export function forCity(views: BannerView[], city: string | null): BannerView[] {
  return views.filter((v) => v.cities.length === 0 || (city !== null && v.cities.includes(city))).slice(0, BANNER_CANDIDATES);
}

const IST_MS = 330 * 60_000;

/** A stored time as a `datetime-local` value in India time ("2026-12-01T09:00"), or "" for none. */
export function istInputValue(iso: string | null): string {
  return iso ? new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 16) : "";
}

/** A `datetime-local` value read as India time → ISO with +05:30, or null when empty or malformed. */
export function istInputToIso(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+05:30` : null;
}
