import { z } from "zod";
import { timeSlots } from "@/lib/db/schema/enums";
import { UPI_ID } from "@/lib/validation/mechanic";
import type { Permission } from "@/lib/auth/permissions";

/*
 * Settings registry (ADR-021 / 09 §7.7): every `app_settings` key, its schema and its default
 * live here. The table only stores overrides; a missing or invalid row falls back to the
 * default, so the app never breaks on a bad value. The admin Settings page (`/admin/settings`,
 * P4-T10; tabs and flags AC-T07) is generated from this list: `group` is its tab, `input` the kind
 * of field, `permission` who may change it (default `settings.edit`). Labels and hints are in
 * messages/*.json (`admin.set.keys.<key>`), like every UI string.
 */

export const SETTING_GROUPS = ["flags", "dispatch", "bookings", "contact", "partners", "referrals", "business", "quality", "sms"] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number];
export type SettingInput = "int" | "number" | "money" | "boolean" | "phone" | "text" | "slots" | "weights" | "localizedText" | "cities";

/** 15 characters: state code, PAN, entity number, Z, check character. */
export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const localizedText = (max: number) => z.object({ en: z.string().trim().min(1).max(max), hi: z.string().trim().min(1).max(max) }).strict();

export const SETTINGS = {
  // ── Flags (AC-T07, 09 §6.8) ──
  // Off: no dispatch round runs; every new booking waits in the dispatch queue for staff.
  auto_dispatch_enabled: { schema: z.boolean(), default: true, group: "flags", input: "boolean" },
  // On: a banner on the website and app, and customers can't book (BOOKINGS_PAUSED); staff phone bookings still work.
  maintenance_mode: { schema: z.boolean(), default: false, group: "flags", input: "boolean" },
  maintenance_message: {
    schema: localizedText(200),
    default: {
      en: "We're doing some maintenance, so new bookings are paused for a short while. Please try again soon.",
      hi: "हम कुछ सुधार कर रहे हैं, इसलिए नई बुकिंग थोड़ी देर के लिए बंद है। कृपया थोड़ी देर बाद फिर कोशिश करें।",
    },
    group: "flags",
    input: "localizedText",
  },
  // Off: "I'm a technician" at sign-up is refused (PARTNER_SIGNUPS_PAUSED); staff onboarding still works.
  partner_signups_enabled: { schema: z.boolean(), default: true, group: "flags", input: "boolean" },
  // Cities (service-area names) where someone who has never booked can't book (NEW_CUSTOMERS_PAUSED).
  customer_signups_paused_cities: { schema: z.array(z.string().trim().min(1).max(64)).max(50), default: [] as string[], group: "flags", input: "cities" },
  // Field agents may approve an application on the spot, in their cities (AC-T01, 09 §2).
  field_can_approve: { schema: z.boolean(), default: false, group: "flags", input: "boolean" },

  // ── Dispatch ──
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
  // P7-T08 (06 §7): on = an unpaid late-cancel fee rides on the customer's next booking; off = paid online on the cancelled one.
  late_cancel_fee_next_booking: { schema: z.boolean(), default: false, group: "bookings", input: "boolean" },
  // Q8: re-visit warranty window
  warranty_days: { schema: z.number().int().min(0).max(365), default: 30, group: "bookings", input: "int" },
  // E.164; empty until the owner sets the support number (P0-T11).
  support_phone: { schema: z.union([z.literal(""), z.string().regex(/^\+91[6-9]\d{9}$/)]), default: "", group: "contact", input: "phone" },
  // WhatsApp chat number (P2-T12); empty = same as support_phone.
  support_whatsapp: { schema: z.union([z.literal(""), z.string().regex(/^\+91[6-9]\d{9}$/)]), default: "", group: "contact", input: "phone" },
  // First message of a chat started from the website's WhatsApp button (P2-T12).
  whatsapp_greeting: {
    schema: localizedText(200),
    default: { en: "Namaste GharCare! I need help with an appliance repair.", hi: "नमस्ते GharCare! मुझे उपकरण रिपेयर के लिए मदद चाहिए।" },
    group: "contact",
    input: "localizedText",
  },
  // How long the partner status screen says an application review usually takes (P3-T04).
  partner_review_days: { schema: z.number().int().min(1).max(14), default: 2, group: "partners", input: "int" },
  // GharCare's UPI ID for "UPI to GharCare" on the complete sheet (P3-T10); empty = not offered.
  company_upi_id: { schema: z.union([z.literal(""), z.string().regex(UPI_ID)]), default: "", group: "partners", input: "text" },
  // ── Referrals (P9-T02, 06 §17.2, ADR-040): off until the owner switches it on; amounts are DRAFT. ──
  referral_enabled: { schema: z.boolean(), default: false, group: "referrals", input: "boolean" },
  // The new customer's flat discount on their first booking.
  referral_new_discount_paise: { schema: z.number().int().min(0).max(100_000), default: 5000, group: "referrals", input: "money" },
  // The friend's one-use reward coupon, once that booking is paid.
  referral_reward_paise: { schema: z.number().int().min(0).max(100_000), default: 5000, group: "referrals", input: "money" },
  referral_reward_valid_days: { schema: z.number().int().min(1).max(365), default: 90, group: "referrals", input: "int" },
  // Rewards per referrer per IST month; more referrals that month are recorded as `capped`.
  referral_monthly_cap: { schema: z.number().int().min(0).max(100), default: 10, group: "referrals", input: "int" },
  // ── Business & invoices (P7-T07): the seller block, frozen into each new invoice. ──
  business_name: { schema: z.string().trim().min(1).max(120), default: "GharCare", group: "business", input: "text" },
  business_address: { schema: z.string().trim().max(250), default: "", group: "business", input: "text" },
  // Only once registered (Q6/Q11); empty = no GSTIN line.
  business_gstin: { schema: z.union([z.literal(""), z.string().regex(GSTIN)]), default: "", group: "business", input: "text" },
  // Grievance officer (IT Rules / DPDP, P8-L3): shown on the legal pages through tokens (AC-T24); empty until named.
  grievance_name: { schema: z.string().trim().max(120), default: "", group: "business", input: "text" },
  grievance_email: { schema: z.union([z.literal(""), z.email().max(120)]), default: "", group: "business", input: "text" },
  grievance_phone: { schema: z.union([z.literal(""), z.string().regex(/^\+91[6-9]\d{9}$/)]), default: "", group: "business", input: "phone" },
  slots_enabled: {
    schema: z.array(z.enum(timeSlots)).min(1).max(timeSlots.length),
    default: ["09_12", "12_15", "15_18"] as (typeof timeSlots)[number][],
    group: "bookings",
    input: "slots",
  },
  // P9-T04 (06 §3.2): a slot with no free technician for the service in the city shows Full.
  slot_capacity_enabled: { schema: z.boolean(), default: false, group: "bookings", input: "boolean" },
  // ── Quality thresholds (AC-T06, 09 §6.3): below them a technician is flagged on the Quality list and in Needs attention. ──
  quality_min_rating: { schema: z.number().min(1).max(5), default: 3.8, group: "quality", input: "number" },
  quality_max_drop_percent: { schema: z.number().int().min(0).max(100), default: 15, group: "quality", input: "int" },
  quality_min_acceptance_percent: { schema: z.number().int().min(0).max(100), default: 50, group: "quality", input: "int" },
  quality_min_on_time_percent: { schema: z.number().int().min(0).max(100), default: 80, group: "quality", input: "int" },
  quality_max_out_of_range: { schema: z.number().int().min(0).max(100), default: 3, group: "quality", input: "int" },
  // A rate is judged only once its own count (offers, jobs, arrivals, reviews) reaches this.
  quality_min_sample: { schema: z.number().int().min(1).max(100), default: 5, group: "quality", input: "int" },
  // Status SMS for customers push can't reach (P6-T10, FR-C-26). Staff resends and the partner welcome still go.
  sms_status_updates_enabled: { schema: z.boolean(), default: true, group: "sms", input: "boolean" },
  // What one SMS costs (MSG91 quote), for the dashboard's monthly estimate. 25 paise = ₹0.25.
  sms_price_paise: { schema: z.number().int().min(0).max(1000), default: 25, group: "sms", input: "money" },
  // WhatsApp booking updates for customers who opted in (P9-T05, 05 §3.3); they replace the status SMS.
  whatsapp_status_updates_enabled: { schema: z.boolean(), default: false, group: "sms", input: "boolean" },
  // What one WhatsApp utility message costs (MSG91 + Meta), for the dashboard. Draft: 15 paise.
  // WhatsApp job updates for technicians who opted in (P9-T06): assigned by staff, rescheduled, cancelled.
  whatsapp_partner_updates_enabled: { schema: z.boolean(), default: false, group: "sms", input: "boolean" },
  whatsapp_price_paise: { schema: z.number().int().min(0).max(1000), default: 15, group: "sms", input: "money" },
} as const satisfies Record<string, { schema: z.ZodType; default: unknown; group: SettingGroup; input: SettingInput; permission?: Permission }>;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;
export type Settings = { [K in SettingKey]: SettingValue<K> };

/** Who may change a key (09 §7.7 v2): its own permission, else `settings.edit`. */
export function settingPermission(key: SettingKey): Permission {
  const entry = SETTINGS[key] as { permission?: Permission };
  return entry.permission ?? "settings.edit";
}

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
