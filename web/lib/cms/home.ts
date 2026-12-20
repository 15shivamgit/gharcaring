import { z } from "zod";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { localize } from "./localize";

/*
 * The home page sections (AC-T10, 09 §7.3 "How AC-T10 builds it"). This list is the only place a
 * section type exists: the editor's forms, the draft rules, the publish check and the code defaults
 * all come from it. Texts are stored in both languages (`titleEn` / `titleHi`); an empty pair means
 * "use the default text".
 */

export const HOME_PAGE = "home";

/** Icons a section may use (drawn by components/marketing/home-icon.tsx). */
export const HOME_ICONS = [
  "calendar-check",
  "user-check",
  "clipboard-check",
  "star",
  "badge-check",
  "indian-rupee",
  "shield-check",
  "map-pinned",
  "wrench",
  "clock",
  "thumbs-up",
  "phone",
] as const;
export type HomeIcon = (typeof HOME_ICONS)[number];

export type TextField = { key: string; max: number; multiline?: boolean };
export type ListDef = { key: "items" | "steps"; min: number; max: number; texts: TextField[] };
export type SectionDef = {
  type: HomeSectionType;
  /** `auto` sections fill their cards from data (catalog, cities); only the headings are edited. */
  kind: "content" | "auto";
  texts: TextField[];
  list?: ListDef;
  image?: boolean;
  visible: boolean;
};

export const HOME_SECTION_TYPES = ["hero", "trust_badges", "featured_services", "how_it_works", "cities", "testimonials", "faq_preview", "partner_cta", "install_cta"] as const;
export type HomeSectionType = (typeof HOME_SECTION_TYPES)[number];

const eyebrow: TextField = { key: "eyebrow", max: 40 };
const title: TextField = { key: "title", max: 60 };

export const HOME_SECTIONS: readonly SectionDef[] = [
  {
    type: "hero",
    kind: "content",
    texts: [eyebrow, title, { key: "accent", max: 60 }, { key: "body", max: 200, multiline: true }, { key: "cta", max: 30 }],
    image: true,
    visible: true,
  },
  { type: "trust_badges", kind: "content", texts: [], list: { key: "items", min: 1, max: 4, texts: [{ key: "label", max: 40 }] }, visible: true },
  { type: "featured_services", kind: "auto", texts: [eyebrow, title], visible: true },
  {
    type: "how_it_works",
    kind: "content",
    texts: [eyebrow, title],
    list: { key: "steps", min: 4, max: 4, texts: [{ key: "title", max: 40 }, { key: "body", max: 160, multiline: true }] },
    visible: true,
  },
  { type: "cities", kind: "auto", texts: [eyebrow, title, { key: "body", max: 240, multiline: true }], visible: true },
  // AC-T12: filled from the published testimonials / the FAQs marked "Home"; left out while empty.
  { type: "testimonials", kind: "auto", texts: [eyebrow, title], visible: true },
  { type: "faq_preview", kind: "auto", texts: [eyebrow, title], visible: true },
  { type: "partner_cta", kind: "content", texts: [title, { key: "body", max: 200, multiline: true }, { key: "cta", max: 30 }], visible: true },
  // Shown by default since the "trust & technician first" layout (the app and partner cards side by side).
  { type: "install_cta", kind: "content", texts: [title, { key: "body", max: 200, multiline: true }, { key: "cta", max: 30 }], visible: true },
];

export function sectionDef(type: unknown): SectionDef | null {
  return HOME_SECTIONS.find((d) => d.type === type) ?? null;
}

export type BilingualData = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function textShape(texts: TextField[]) {
  return Object.fromEntries(texts.flatMap((f) => [`${f.key}En`, `${f.key}Hi`].map((k) => [k, z.string().max(f.max, "tooLong")])));
}

/** The draft rule for a section's data: known keys only, lengths, icons from the list. */
export function sectionSchema(def: SectionDef) {
  const shape: Record<string, z.ZodType> = textShape(def.texts);
  if (def.image) shape.imageId = z.union([z.literal(""), z.string().regex(UUID)]);
  if (def.list) {
    const item = z.object({ icon: z.enum(HOME_ICONS), ...textShape(def.list.texts) }).strict();
    shape[def.list.key] = z.array(item).min(def.list.min).max(def.list.max);
  }
  return z.object(shape).strict();
}

const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";

/**
 * Texts filled in one language but not the other (`title`, `steps.2.body`): publishing refuses
 * them. Both empty is fine (the default text is used).
 */
export function missingLanguages(def: SectionDef, data: BilingualData): string[] {
  const check = (texts: TextField[], source: Record<string, unknown>, prefix: string) =>
    texts.filter((f) => filled(source[`${f.key}En`]) !== filled(source[`${f.key}Hi`])).map((f) => `${prefix}${f.key}`);
  const out = check(def.texts, data, "");
  if (def.list) {
    const items = (data[def.list.key] as Record<string, unknown>[] | undefined) ?? [];
    items.forEach((item, i) => out.push(...check(def.list!.texts, item, `${def.list!.key}.${i}.`)));
  }
  return out;
}

/** Today's texts from both dictionaries: what an empty CMS shows. */
export function homeDefaults(en: Messages, hi: Messages): Record<HomeSectionType, BilingualData> {
  const both = (pick: (m: Messages) => string, key: string) => ({ [`${key}En`]: pick(en), [`${key}Hi`]: pick(hi) });
  const steps = (["book", "assign", "approve", "done"] as const).map((step, i) => ({
    icon: (["calendar-check", "user-check", "clipboard-check", "star"] as const)[i],
    ...both((m) => m.home.steps[step].title, "title"),
    ...both((m) => m.home.steps[step].body, "body"),
  }));
  const badges = (["verified", "priceFirst", "otp", "tracking"] as const).map((badge, i) => ({
    icon: (["badge-check", "indian-rupee", "shield-check", "map-pinned"] as const)[i],
    ...both((m) => m.home.trust[badge], "label"),
  }));
  return {
    hero: {
      ...both((m) => m.home.eyebrow, "eyebrow"),
      ...both((m) => m.home.heroTitle, "title"),
      ...both((m) => m.home.heroTitleAccent, "accent"),
      ...both((m) => m.home.heroBody, "body"),
      ...both((m) => m.common.bookService, "cta"),
      imageId: "",
    },
    trust_badges: { items: badges },
    featured_services: { ...both((m) => m.home.servicesEyebrow, "eyebrow"), ...both((m) => m.home.servicesTitle, "title") },
    how_it_works: { ...both((m) => m.home.howEyebrow, "eyebrow"), ...both((m) => m.home.howTitle, "title"), steps },
    cities: { ...both((m) => m.home.citiesEyebrow, "eyebrow"), ...both((m) => m.home.citiesTitle, "title"), ...both((m) => m.home.citiesBody, "body") },
    testimonials: { ...both((m) => m.home.testimonialsEyebrow, "eyebrow"), ...both((m) => m.home.testimonialsTitle, "title") },
    faq_preview: { ...both((m) => m.home.faqEyebrow, "eyebrow"), ...both((m) => m.home.faqTitle, "title") },
    partner_cta: { ...both((m) => m.home.partnerTitle, "title"), ...both((m) => m.home.partnerBody, "body"), ...both((m) => m.home.partnerCta, "cta") },
    install_cta: { ...both((m) => m.install.title, "title"), ...both((m) => m.install.body, "body"), ...both((m) => m.home.installCta, "cta") },
  };
}

/** Empty texts (both languages) take the default's; list items take the default item at their place. */
function fillTexts(texts: TextField[], data: Record<string, unknown>, fallback: Record<string, unknown>): Record<string, unknown> {
  const out = { ...data };
  for (const f of texts) {
    if (!filled(data[`${f.key}En`]) && !filled(data[`${f.key}Hi`])) {
      out[`${f.key}En`] = fallback[`${f.key}En`];
      out[`${f.key}Hi`] = fallback[`${f.key}Hi`];
    }
  }
  return out;
}

export function withDefaults(def: SectionDef, data: BilingualData, fallback: BilingualData): BilingualData {
  const out = fillTexts(def.texts, data, fallback);
  if (def.list) {
    const items = (data[def.list.key] as Record<string, unknown>[] | undefined) ?? (fallback[def.list.key] as Record<string, unknown>[]);
    const defaults = fallback[def.list.key] as Record<string, unknown>[];
    out[def.list.key] = items.map((item, i) => fillTexts(def.list!.texts, item, defaults[i] ?? {}));
  }
  return out;
}

export type HomeBlock = { type: string; content: { sort: number; visible: boolean; data: BilingualData } };
export type HomeSection = { type: HomeSectionType; data: Record<string, unknown> };

/**
 * The visible sections in order, in one language: a section's block when there is one (texts it
 * left empty use the defaults), otherwise the default section at its default place.
 */
export function buildHome(blocks: HomeBlock[], defaults: Record<HomeSectionType, BilingualData>, locale: Locale): HomeSection[] {
  return HOME_SECTIONS.map((def, index) => {
    const block = blocks.find((b) => b.type === def.type);
    const content = block?.content ?? { sort: index, visible: def.visible, data: defaults[def.type] };
    return { def, content };
  })
    .filter(({ content }) => content.visible)
    .sort((a, b) => a.content.sort - b.content.sort)
    .map(({ def, content }) => ({ type: def.type, data: localize(withDefaults(def, content.data, defaults[def.type]), locale) as Record<string, unknown> }));
}
