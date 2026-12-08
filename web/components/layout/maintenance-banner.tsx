import { Wrench } from "lucide-react";
import { getLocale } from "@/lib/i18n/dictionaries";
import { getPublicSettings } from "@/lib/settings/cached";

/**
 * Maintenance mode (AC-T07, 09 §6.8): the staff's message in a strip at the top of the website and
 * the customer app (and the phone-booking form). Nothing when it is off. Reads the cached public
 * settings, which the Settings page expires on save.
 */
export async function MaintenanceBanner() {
  const [{ maintenance }, locale] = await Promise.all([getPublicSettings(), getLocale()]);
  if (!maintenance) return null;
  return (
    <div role="status" className="bg-amber-100 px-4 py-2 text-center text-sm font-semibold text-amber-800" data-testid="maintenance-banner">
      <Wrench aria-hidden="true" className="mr-1.5 inline size-4 align-[-2px]" />
      <span lang={locale}>{maintenance[locale]}</span>
    </div>
  );
}
