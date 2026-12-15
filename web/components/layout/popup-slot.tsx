import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getPopup } from "@/lib/cms/cached";
import { popupForCity, type PopupAudience } from "@/lib/cms/popups";
import { PopupWatcher } from "@/components/shared/popup-watcher";

/**
 * The live popup of an audience (AC-T22, 09 §7.12), as a tiny watcher; the overlay loads when its
 * trigger fires. Customers' popups follow their default address's city (`city`).
 */
export async function PopupSlot({ audience, city = null }: { audience: PopupAudience; city?: string | null }) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const popup = popupForCity(await getPopup(audience, locale), city);
  if (!popup) return null;
  return <PopupWatcher popup={popup} t={t.popup} />;
}
