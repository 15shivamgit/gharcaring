import "server-only";
import { listActiveCategories } from "@/lib/data/catalog";
import { readCmsSettings } from "@/lib/data/cms";
import { getAllSettings } from "@/lib/data/settings";
import { toPublicService } from "@/lib/catalog/model";
import { mergeSiteSettings, publicSiteSettings, siteSettingDefaults } from "@/lib/cms/site-settings";
import { buildTokenValues } from "@/lib/cms/token-values";
import type { TokenValues } from "@/lib/cms/tokens";
import { locales, type Locale } from "@/lib/i18n/config";
import { loadMessages } from "@/lib/i18n/messages";
import { readRazorpayConfig } from "@/lib/payments/config";

/**
 * Today's token values in both languages, read from MySQL now (AC-T24): the publish guard and
 * the editor check pages against these, never against a cached copy.
 */
export async function readTokenValues(): Promise<Record<Locale, TokenValues>> {
  const [settings, categories, saved, en, hi] = await Promise.all([getAllSettings(), listActiveCategories(), readCmsSettings(), loadMessages("en"), loadMessages("hi")]);
  const site = mergeSiteSettings(saved, siteSettingDefaults(en, hi));
  const services = categories.map(toPublicService);
  const onlinePayments = readRazorpayConfig() !== null;
  return Object.fromEntries(
    locales.map((locale) => {
      const { email, hours } = publicSiteSettings(site, locale);
      return [locale, buildTokenValues({ settings, site: { email, hours }, services, onlinePayments }, locale)];
    }),
  ) as Record<Locale, TokenValues>;
}
