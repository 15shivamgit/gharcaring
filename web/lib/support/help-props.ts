import "server-only";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/config";
import { getPublicSettings } from "@/lib/settings/cached";
import { formatPhoneDisplay, telHref, whatsappHref } from "./links";

/** Props for <HelpSheet>: links from app_settings; with a booking code, the WhatsApp text names it. */
export async function helpSheetProps(locale: Locale, bookingCode?: string) {
  const [t, { support }] = await Promise.all([getDictionary(), getPublicSettings()]);
  const text = bookingCode ? fmt(t.help.bookingMessage, { code: bookingCode }) : support.greeting[locale];
  return {
    call: support.phone ? { href: telHref(support.phone), label: formatPhoneDisplay(support.phone) } : null,
    whatsappHref: support.whatsapp ? whatsappHref(support.whatsapp, text) : null,
    faqHref: `/${locale}/faq`,
    t: t.help,
  };
}
