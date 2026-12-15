import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getSiteSettings } from "@/lib/cms/cached";
import { tagKinds } from "@/lib/consent/consent";
import { TrackingTags } from "@/components/shared/tracking-tags";

/**
 * Tracking tags and their cookie banner (AC-T22, 09 §7.13), on the website and in the customer app:
 * nothing at all while no id is set in Site settings → Tracking.
 */
export async function TrackingSlot() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { tracking } = await getSiteSettings(locale);
  if (tagKinds(tracking).length === 0) return null;
  return <TrackingTags ids={tracking} privacyHref={`/${locale}/privacy`} t={t.cookies} />;
}
