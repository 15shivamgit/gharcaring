import { z } from "zod";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { localize } from "./localize";

/*
 * Website → Site settings (AC-T10, 09 §7.1): one `cms_settings` row per group. Texts are stored
 * in both languages; an empty text uses today's text from messages/*.json. Support phone and
 * WhatsApp are not here: they stay in Settings → Contact (bookings and SMS use them).
 */

export const SITE_SETTING_KEYS = ["site", "contact", "social", "footer", "seo"] as const;
export type SiteSettingKey = (typeof SITE_SETTING_KEYS)[number];

const text = (max: number) => z.string().trim().max(max, "tooLong");
const pair = <K extends string>(key: K, max: number) => ({ [`${key}En`]: text(max), [`${key}Hi`]: text(max) }) as Record<`${K}En` | `${K}Hi`, ReturnType<typeof text>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A social profile: an https link, or empty. */
const link = z.union([z.literal(""), z.url({ protocol: /^https$/, hostname: z.regexes.domain }).max(200)]);

export const SITE_SETTING_SCHEMAS = {
  site: z.object({ ...pair("tagline", 60) }).strict(),
  contact: z.object({ email: z.union([z.literal(""), z.email().max(120)]), ...pair("address", 200), ...pair("hours", 80) }).strict(),
  social: z.object({ facebook: link, instagram: link, youtube: link, x: link }).strict(),
  footer: z.object({ ...pair("text", 240) }).strict(),
  seo: z.object({ ...pair("title", 60), ...pair("description", 160), ogImageId: z.union([z.literal(""), z.string().regex(UUID)]) }).strict(),
} satisfies Record<SiteSettingKey, z.ZodType>;

export type SiteSettingValues = { [K in SiteSettingKey]: z.output<(typeof SITE_SETTING_SCHEMAS)[K]> };

/** The form's starting values when nothing is saved: the texts used today, other fields empty. */
export function siteSettingDefaults(en: Messages, hi: Messages): SiteSettingValues {
  return {
    site: { taglineEn: en.common.tagline, taglineHi: hi.common.tagline },
    contact: { email: "", addressEn: "", addressHi: "", hoursEn: "", hoursHi: "" },
    social: { facebook: "", instagram: "", youtube: "", x: "" },
    footer: { textEn: en.footer.about, textHi: hi.footer.about },
    seo: { titleEn: en.meta.homeTitle, titleHi: hi.meta.homeTitle, descriptionEn: en.meta.homeDescription, descriptionHi: hi.meta.homeDescription, ogImageId: "" },
  };
}

/** Saved values over the defaults; a saved value that no longer passes its schema is ignored. */
export function mergeSiteSettings(saved: Record<string, unknown>, defaults: SiteSettingValues): SiteSettingValues {
  const out = { ...defaults } as Record<SiteSettingKey, Record<string, string>>;
  for (const key of SITE_SETTING_KEYS) {
    const r = SITE_SETTING_SCHEMAS[key].safeParse(saved[key]);
    if (!r.success) continue;
    const fallback = defaults[key] as Record<string, string>;
    const data = { ...(r.data as Record<string, string>) };
    // A text left empty in both languages uses the default; one language alone is kept (Hindi
    // then falls back to the English text, not to an old default).
    for (const k of Object.keys(data).filter((k) => k.endsWith("En"))) {
      const base = k.slice(0, -2);
      if (!data[`${base}En`] && !data[`${base}Hi`]) Object.assign(data, { [`${base}En`]: fallback[`${base}En`], [`${base}Hi`]: fallback[`${base}Hi`] });
    }
    out[key] = data;
  }
  return out as SiteSettingValues;
}

export type PublicSiteSettings = {
  tagline: string;
  footerText: string;
  email: string;
  address: string;
  hours: string;
  social: { name: "facebook" | "instagram" | "youtube" | "x"; href: string }[];
  seoTitle: string;
  seoDescription: string;
  ogImageId: string;
};

/** What public pages show, in one language (Hindi falls back to English). */
export function publicSiteSettings(values: SiteSettingValues, locale: Locale): PublicSiteSettings {
  const one = (data: Record<string, string>) => localize(data, locale) as Record<string, string>;
  const site = one(values.site);
  const contact = one(values.contact);
  const footer = one(values.footer);
  const seo = one(values.seo);
  return {
    tagline: site.tagline!,
    footerText: footer.text!,
    email: contact.email!,
    address: contact.address!,
    hours: contact.hours!,
    social: (["facebook", "instagram", "youtube", "x"] as const).filter((name) => values.social[name]).map((name) => ({ name, href: values.social[name] })),
    seoTitle: seo.title!,
    seoDescription: seo.description!,
    ogImageId: values.seo.ogImageId,
  };
}
