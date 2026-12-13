import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getBanners } from "@/lib/cms/cached";
import { forCity, type BannerPlace } from "@/lib/cms/banners";
import { BannerStrip } from "@/components/shared/banner-strip";

/**
 * The banner of one placement (AC-T13, 09 §7.3): the live ones (cached, ending on time), those for
 * every city plus the visitor's city, best first. Nothing when none applies.
 */
export async function BannerSlot({
  placement,
  city = null,
  variant = "card",
  className,
}: {
  placement: BannerPlace;
  city?: string | null;
  variant?: "strip" | "card";
  className?: string;
}) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const banners = forCity(await getBanners(placement, locale), city);
  if (banners.length === 0) return null;
  return <BannerStrip banners={banners} variant={variant} lang={locale} t={t.banners} className={className} />;
}
