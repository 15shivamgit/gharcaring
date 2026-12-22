import { CITIES } from "@/lib/catalog/cities";
import type { PublicService } from "@/lib/catalog/model";
import type { Locale } from "@/lib/i18n/config";
import type { Settings } from "@/lib/settings/registry";
import { formatPhoneDisplay } from "@/lib/support/links";
import { formatINR } from "@/lib/utils/money";
import { tokenCatalogue, type TokenValues } from "./tokens";

/*
 * Today's token values in one language (AC-T24, 09 §7.8), from Settings, Website → Site settings,
 * the catalog and the payment keys. Pure: lib/cms/cached.ts caches it for public pages and the
 * publish guard reads it fresh (lib/data/token-values.ts).
 */

export type TokenSettings = Pick<
  Settings,
  | "support_phone"
  | "support_whatsapp"
  | "warranty_days"
  | "late_cancel_fee_paise"
  | "late_cancel_fee_next_booking"
  | "business_name"
  | "business_address"
  | "business_gstin"
  | "grievance_name"
  | "grievance_email"
  | "grievance_phone"
>;

export type TokenSources = {
  settings: TokenSettings;
  /** Site settings' contact email and hours, already in this language. */
  site: { email: string; hours: string };
  services: readonly (Pick<PublicService, "slug" | "name" | "rateCard" | "inspectionFeePaise"> & { kind?: PublicService["kind"] })[];
  onlinePayments: boolean;
};

const phone = (e164: string) => (e164 ? formatPhoneDisplay(e164) : null);
const text = (value: string) => value.trim() || null;

function feeLowest(services: TokenSources["services"], money: (paise: number) => string): string | null {
  const fees = services.filter((s) => s.kind !== "scrap").map((s) => s.inspectionFeePaise);
  return fees.length ? money(Math.min(...fees)) : null;
}

export function buildTokenValues({ settings: s, site, services, onlinePayments }: TokenSources, locale: Locale): TokenValues {
  const money = (paise: number) => formatINR(paise, locale);
  const tokens: Record<string, string | null> = {
    support_phone: phone(s.support_phone),
    support_whatsapp: phone(s.support_whatsapp),
    support_email: text(site.email),
    support_hours: text(site.hours),
    warranty_days: String(s.warranty_days),
    late_cancel_fee: money(s.late_cancel_fee_paise),
    // The lowest inspection fee ("from ₹149", AC-T12); nothing while the catalog is empty. Free
    // scrap pickups (P8-T18, 06 §16) don't count.
    inspection_fee_from: feeLowest(services, money),
    cities_served: CITIES.map((c) => c[locale]).join(", "),
    "business.name": text(s.business_name),
    "business.address": text(s.business_address),
    "business.gstin": text(s.business_gstin),
    "grievance.name": text(s.grievance_name),
    "grievance.email": text(s.grievance_email),
    "grievance.phone": phone(s.grievance_phone),
  };
  for (const service of services) {
    tokens[`fee.${service.slug}`] = money(service.inspectionFeePaise);
    for (const item of service.rateCard)
      tokens[`rate.${service.slug}.${item.key}`] = item.min_paise === item.max_paise ? money(item.min_paise) : `${money(item.min_paise)} – ${money(item.max_paise)}`;
  }
  const labels = Object.fromEntries(tokenCatalogue(services).map((t) => [t.name, t[locale]]));
  const conditions: Record<string, boolean> = { "payment.online_enabled": onlinePayments, "late_cancel_fee.next_booking": s.late_cancel_fee_next_booking };
  return { tokens, conditions, labels };
}

