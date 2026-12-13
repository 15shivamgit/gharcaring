import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { markdownText } from "./markdown";
import { checkTemplate, renderTemplate, type TokenValues } from "./tokens";

/*
 * FAQs (AC-T12, 09 §7.3 "How AC-T12 builds it"): the fixed categories, the built-in questions
 * (messages/*.json, shown while the table is empty), the publish checks and the public lists.
 * Questions and answers may use live tokens (§7.8); answers are Markdown.
 */

export const FAQ_CATEGORIES = ["booking", "fees", "otp", "cancel", "payment", "safety"] as const;
export type FaqCategory = (typeof FAQ_CATEGORIES)[number];
export const FAQ_PLACES = ["faq", "home", "service"] as const;
export type FaqPlace = (typeof FAQ_PLACES)[number];

export const FAQ_Q_MAX = 200;
export const FAQ_A_MAX = 1500;
/** At most this many on the home page. */
export const HOME_FAQ_LIMIT = 6;

export type FaqContent = {
  category: FaqCategory;
  qEn: string;
  qHi: string;
  aEn: string;
  aHi: string;
  showOn: FaqPlace[];
  serviceId: string | null;
};
export type FaqItem = FaqContent & { id: string; sort: number; isPublished: boolean };

/** Built-in questions that also show on the home page / service pages. */
const BUILTIN_HOME = new Set(["booking-how", "fees-inspection", "cancel-how", "payment-warranty"]);
const BUILTIN_SERVICE = new Set(["fees-inspection", "fees-estimate", "payment-warranty"]);

/** Today's FAQ page from both dictionaries (ids `builtin:<category>-<key>`), all published. */
export function builtinFaqs(en: Messages, hi: Messages): FaqItem[] {
  return FAQ_CATEGORIES.flatMap((category) =>
    Object.keys(en.faq.sections[category].items).map((key, sort) => {
      const id = `${category}-${key}`;
      const pick = (m: Messages) => (m.faq.sections[category].items as Record<string, { q: string; a: string }>)[key]!;
      const showOn: FaqPlace[] = ["faq", ...(BUILTIN_HOME.has(id) ? (["home"] as const) : []), ...(BUILTIN_SERVICE.has(id) ? (["service"] as const) : [])];
      return { id: `builtin:${id}`, category, qEn: pick(en).q, qHi: pick(hi).q, aEn: pick(en).a, aHi: pick(hi).a, showOn, serviceId: null, sort, isPublished: true };
    }),
  );
}

const blank = (v: string) => v.trim() === "";

/**
 * What keeps an FAQ from being published: an empty question or answer (`qEn`…), no place to
 * show (`showOn`), a broken token (`tokensEn`) or a placeholder (`placeholdersHi`).
 */
export function faqProblems(c: FaqContent, values: Record<Locale, TokenValues>): string[] {
  const problems: string[] = [];
  for (const key of ["qEn", "qHi", "aEn", "aHi"] as const) if (blank(c[key])) problems.push(key);
  if (c.showOn.length === 0) problems.push("showOn");
  for (const [locale, lang] of [["en", "En"], ["hi", "Hi"]] as const) {
    const q = checkTemplate(c[`q${lang}`], values[locale]);
    const a = checkTemplate(c[`a${lang}`], values[locale]);
    if (q.errors.length || a.errors.length) problems.push(`tokens${lang}`);
    if (q.placeholders.length || a.placeholders.length) problems.push(`placeholders${lang}`);
  }
  return problems;
}

export type FaqView = { id: string; category: FaqCategory; q: string; a: string; text: string };

/**
 * The FAQs one place shows, in one language, tokens filled: published ones (all of them in
 * Draft Mode), by category in the fixed order, then their own order. On a service page: those
 * for every service and those for this one.
 */
export function faqsFor(items: FaqItem[], place: FaqPlace, values: TokenValues, locale: Locale, { serviceId = null, drafts = false }: { serviceId?: string | null; drafts?: boolean } = {}): FaqView[] {
  const lang = locale === "hi" ? "Hi" : "En";
  return items
    .filter((f) => (f.isPublished || drafts) && f.showOn.includes(place) && (place !== "service" || f.serviceId === null || f.serviceId === serviceId))
    .sort((a, b) => FAQ_CATEGORIES.indexOf(a.category) - FAQ_CATEGORIES.indexOf(b.category) || a.sort - b.sort)
    .map((f) => {
      const a = renderTemplate(f[`a${lang}`], values);
      return { id: f.id, category: f.category, q: markdownText(renderTemplate(f[`q${lang}`], values)), a, text: markdownText(a) };
    });
}

/** FAQs grouped by category (the FAQ page), empty categories left out. */
export function groupFaqs(views: FaqView[]): { category: FaqCategory; items: FaqView[] }[] {
  return FAQ_CATEGORIES.map((category) => ({ category, items: views.filter((v) => v.category === category) })).filter((g) => g.items.length > 0);
}
