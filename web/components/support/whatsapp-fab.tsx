import { MessageCircle } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getPublicSettings } from "@/lib/settings/cached";
import { whatsappHref } from "@/lib/support/links";

/**
 * Floating WhatsApp button on the public website (P2-T12, FR-A-10). A plain link, no client JS.
 * Not rendered until a number is set. It lives only in the marketing layout, so it never covers
 * the booking or payment steps (those are inside /app).
 */
export async function WhatsAppFab() {
  const [t, locale, settings] = await Promise.all([getDictionary(), getLocale(), getPublicSettings()]);
  const number = settings.support.whatsapp;
  if (!number) return null;
  return (
    <a
      href={whatsappHref(number, settings.support.greeting[locale])}
      target="_blank"
      rel="noreferrer"
      aria-label={t.help.fab}
      title={t.help.fab}
      data-testid="whatsapp-fab"
      className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 grid size-14 place-items-center rounded-full bg-green-700 text-white shadow-[var(--shadow-sheet)] hover:brightness-95 md:right-6 md:bottom-6"
    >
      <MessageCircle aria-hidden="true" className="size-7" />
    </a>
  );
}
