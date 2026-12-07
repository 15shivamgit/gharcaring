import { z } from "zod";
import { timeSlots } from "@/lib/db/schema/enums";
import { UPI_ID } from "@/lib/validation/mechanic";

/*
 * Settings registry (ADR-021 / 09 §7.7): every `app_settings` key, its schema and its default
 * live here. The table only stores overrides; a missing or invalid row falls back to the
 * default, so the app never breaks on a bad value. The admin Settings page (`/admin/settings`,
 * P4-T10) is generated from this list: `group` is its section, `input` the kind of field. Labels
 * and hints are in messages/*.json (`admin.settings.keys.<key>`), like every UI string.
 */

export const SETTING_GROUPS = ["dispatch", "bookings", "contact", "partners", "sms"] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number];
export type SettingInput = "int" | "number" | "money" | "boolean" | "phone" | "text" | "slots" | "weights" | "localizedText";

export const SETTINGS = {
  offer_timeout_seconds: { schema: z.number().int().min(30).max(600), default: 90, group: "dispatch", input: "int" },
  dispatch_radius_km: { schema: z.number().min(1).max(50), default: 10, group: "dispatch", input: "number" },
  max_dispatch_attempts: { schema: z.number().int().min(1).max(20), default: 5, group: "dispatch", input: "int" },
  // Salaried in-house technicians first (ADR-028): first in the assign picker now, a score bonus in dispatch (P4-T07).
  dispatch_prefer_in_house: { schema: z.boolean(), default: true, group: "dispatch", input: "boolean" },
  // Dispatch score (06 §4, P4-T07): distance, rating, 30-day acceptance, and the in-house bonus.
  dispatch_score_weights: {
    schema: z
      .object({ distance: z.number().min(0).max(1), rating: z.number().min(0).max(1), acceptance: z.number().min(0).max(1), inHouse: z.number().min(0).max(1) })
      .strict(),
    default: { distance: 0.6, rating: 0.3, acceptance: 0.1, inHouse: 0.2 },
    group: "dispatch",
    input: "weights",
  },
  commission_percent: { schema: z.number().min(0).max(100), default: 20, group: "partners", input: "number" },
  // PARKING-LOT Q5: ₹49
  late_cancel_fee_paise: { schema: z.number().int().min(0).max(100_000), default: 4900, group: "bookings", input: "money" },
  // Q8: re-visit warranty window
  warranty_days: { schema: z.number().int().min(0).max(365), default: 30, group: "bookings", input: "int" },
  // E.164; empty until the owner sets the support number (P0-T11).
  support_phone: { schema: z.union([z.literal(""), z.string().regex(/^\+91[6-9]\d{9}$/)]), default: "", group: "contact", input: "phone" },
  // WhatsApp chat number (P2-T12); empty = same as support_phone.
  support_whatsapp: { schema: z.union([z.literal(""), z.string().regex(/^\+91[6-9]\d{9}$/)]), default: "", group: "contact", input: "phone" },
  // First message of a chat started from the website's WhatsApp button (P2-T12).
  whatsapp_greeting: {
    schema: z.object({ en: z.string().trim().min(1).max(200), hi: z.string().trim().min(1).max(200) }).strict(),
    default: { en: "Namaste GharCare! I need help with an appliance repair.", hi: "नमस्ते GharCare! मुझे उपकरण रिपेयर के लिए मदद चाहिए।" },
    group: "contact",
    input: "localizedText",
  },
  // How long the partner status screen says an application review usually takes (P3-T04).
  partner_review_days: { schema: z.number().int().min(1).max(14), default: 2, group: "partners", input: "int" },
  // Field agents may approve an application on the spot, in their cities (AC-T01, 09 §2).
  field_can_approve: { schema: z.boolean(), default: false, group: "partners", input: "boolean" },
  // GharCare's UPI ID for "UPI to GharCare" on the complete sheet (P3-T10); empty = not offered.
  company_upi_id: { schema: z.union([z.literal(""), z.string().regex(UPI_ID)]), default: "", group: "partners", input: "text" },
  slots_enabled: {
    schema: z.array(z.enum(timeSlots)).min(1).max(timeSlots.length),
    default: ["09_12", "12_15", "15_18"] as (typeof timeSlots)[number][],
    group: "bookings",
    input: "slots",
  },
  // Status SMS for customers push can't reach (P6-T10, FR-C-26). Staff resends and the partner welcome still go.
  sms_status_updates_enabled: { schema: z.boolean(), default: true, group: "sms", input: "boolean" },
  // What one SMS costs (MSG91 quote), for the dashboard's monthly estimate. 25 paise = ₹0.25.
  sms_price_paise: { schema: z.number().int().min(0).max(1000), default: 25, group: "sms", input: "money" },
} as const satisfies Record<string, { schema: z.ZodType; default: unknown; group: SettingGroup; input: SettingInput }>;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;
export type Settings = { [K in SettingKey]: SettingValue<K> };

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTINGS, key);
}

/** Stored value if it is valid for the key, else the default. */
export function resolveSetting<K extends SettingKey>(key: K, stored: unknown): SettingValue<K> {
  const parsed = SETTINGS[key].schema.safeParse(stored);
  return (parsed.success ? parsed.data : SETTINGS[key].default) as SettingValue<K>;
}

export function defaultSettings(): Settings {
  return Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v.default])) as Settings;
}
