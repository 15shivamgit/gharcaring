import type { Locale } from "@/lib/i18n/config";

/*
 * Support contact links (P2-T12, FR-A-09/10). Pure, so the server pages, the help sheet and the
 * floating WhatsApp button build the same links. Numbers are E.164 (+91…), from app_settings.
 */

export type SupportContact = {
  /** E.164 or null when the owner hasn't set it yet. */
  phone: string | null;
  /** E.164 chat number (falls back to the phone) or null. */
  whatsapp: string | null;
  greeting: Record<Locale, string>;
};

/** From the stored settings: empty strings mean "not set"; WhatsApp falls back to the phone. */
export function supportContactFrom(s: { support_phone: string; support_whatsapp: string; whatsapp_greeting: Record<Locale, string> }): SupportContact {
  const phone = s.support_phone || null;
  return { phone, whatsapp: s.support_whatsapp || phone, greeting: s.whatsapp_greeting };
}

export function telHref(e164: string): string {
  return `tel:${e164}`;
}

/** wa.me wants the number as digits only (country code, no "+"). */
export function whatsappHref(e164: string, text: string): string {
  return `https://wa.me/${e164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/** "+919876543210" → "+91 98765 43210" for display. */
export function formatPhoneDisplay(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}
