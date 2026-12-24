import type { Locale } from "@/lib/i18n/config";
import type { NotificationType } from "@/lib/notifications/catalog";
import type { TimeSlot } from "@/lib/db/schema/enums";
import { SMS_TIMEOUT_MS, type SmsResult } from "./msg91";
import { msg91Mobile, smsAmount, smsDate, smsMaxAgeMs, smsPhone, type SmsFacts } from "./templates";

/*
 * WhatsApp booking updates (P9-T05, 05 §3.3): the Meta-approved utility templates sent through
 * MSG91's "Send WhatsApp Template", for customers who opted in. Settings come from the environment
 * at request time:
 *   MSG91_AUTH_KEY, MSG91_WHATSAPP_NUMBER   — shared with the WhatsApp OTP (05 §3.2)
 *   MSG91_WHATSAPP_TEMPLATE_<KEY>           — the template's name (language MSG91_WHATSAPP_LANGUAGE, default en)
 *   MSG91_WHATSAPP_TEMPLATE_<KEY>_HI        — optional: the template with a Hindi (hi) translation
 * No number → off; no name → that update is off. Never logs the values (they hold the start code).
 * Partners' job updates (P9-T06) are WhatsApp only: no SMS twin, no fallback.
 */

export const MSG91_WHATSAPP_URL = "https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/";

export const WHATSAPP_TEMPLATES = [
  "booking_confirmed",
  "technician_assigned",
  "on_the_way",
  "job_completed",
  "revisit_approved",
  "partner_job_assigned",
  "partner_job_rescheduled",
  "partner_job_cancelled",
] as const;
export type WhatsAppTemplate = (typeof WHATSAPP_TEMPLATES)[number];
export type PartnerWhatsAppTemplate = Extract<WhatsAppTemplate, `partner_${string}`>;

/** The technician notifications that have a WhatsApp twin (P9-T06). Offers stay push only. */
const PARTNER_BY_NOTICE: Partial<Record<NotificationType, PartnerWhatsAppTemplate>> = {
  job_assigned: "partner_job_assigned",
  job_rescheduled: "partner_job_rescheduled",
  job_cancelled: "partner_job_cancelled",
  job_removed: "partner_job_cancelled",
};

export function partnerWhatsAppTemplateFor(type: NotificationType): PartnerWhatsAppTemplate | null {
  return PARTNER_BY_NOTICE[type] ?? null;
}

export function isPartnerWhatsAppTemplate(template: WhatsAppTemplate): template is PartnerWhatsAppTemplate {
  return template.startsWith("partner_");
}

/** Past this age a queued message is no longer news (customers: as the SMS; partners: 12 h). */
export function whatsAppMaxAgeMs(template: WhatsAppTemplate): number {
  return isPartnerWhatsAppTemplate(template) ? 12 * 60 * 60_000 : smsMaxAgeMs(template);
}

export function isWhatsAppTemplate(value: string): value is WhatsAppTemplate {
  return (WHATSAPP_TEMPLATES as readonly string[]).includes(value);
}

type Env = Record<string, string | undefined>;
type Name = { name: string; language: string };
export type WhatsAppConfig = { authKey: string; number: string; templates: Partial<Record<WhatsAppTemplate, { en: Name; hi: Name | null }>> };

const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/;
const LANGUAGE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

export function whatsAppEnvName(template: WhatsAppTemplate): string {
  return `MSG91_WHATSAPP_TEMPLATE_${template.toUpperCase()}`;
}

function nameFrom(value: string | undefined): string | null {
  const name = value?.trim();
  return name && TEMPLATE_NAME.test(name) ? name : null;
}

export function readWhatsAppConfig(env: Env = process.env): WhatsAppConfig | null {
  const authKey = env.MSG91_AUTH_KEY?.trim();
  const number = env.MSG91_WHATSAPP_NUMBER?.trim().replace(/^\+/, "");
  if (!authKey || !number || !/^\d{10,15}$/.test(number)) return null;
  const lang = env.MSG91_WHATSAPP_LANGUAGE?.trim() || "en";
  const language = LANGUAGE.test(lang) ? lang : "en";
  const templates: WhatsAppConfig["templates"] = {};
  for (const template of WHATSAPP_TEMPLATES) {
    const en = nameFrom(env[whatsAppEnvName(template)]);
    if (!en) continue;
    const hi = nameFrom(env[`${whatsAppEnvName(template)}_HI`]);
    templates[template] = { en: { name: en, language }, hi: hi ? { name: hi, language: "hi" } : null };
  }
  return { authKey, number, templates };
}

/** The template for this reader's language (Hindi falls back to English), or null when it is off. */
export function whatsAppTemplateName(config: WhatsAppConfig | null, template: WhatsAppTemplate, locale: Locale): Name | null {
  const names = config?.templates[template];
  if (!names) return null;
  return locale === "hi" && names.hi ? names.hi : names.en;
}

/** This update can go on WhatsApp here (auth key, number and its template are set). */
export function whatsAppReady(template: WhatsAppTemplate, env: Env = process.env): boolean {
  return whatsAppTemplateName(readWhatsAppConfig(env), template, "en") !== null;
}

/**
 * An opted-in customer gets the WhatsApp update while staff leave it on and it is set up. It
 * replaces the status SMS; `fallbackSms` says whether the SMS goes if WhatsApp is refused.
 */
export function wantsWhatsApp(f: { enabled: boolean; optedIn: boolean; ready: boolean }): boolean {
  return f.enabled && f.optedIn && f.ready;
}

// ── Values ────────────────────────────────────────────────────────────────────
// Unicode is fine on WhatsApp (₹, en dash, a name in Hindi). Meta refuses line breaks and tabs in a
// value, and long runs of spaces; 60 characters is plenty for any of them.

const VALUE_MAX = 60;
const SLOTS: Record<TimeSlot, string> = { "09_12": "9 AM – 12 PM", "12_15": "12 – 3 PM", "15_18": "3 – 6 PM", "18_20": "6 – 8 PM" };

/** One body value: one line, single spaces, at most 60 characters (`fallback` when empty). */
export function whatsAppText(value: string, fallback: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return (text || fallback).slice(0, VALUE_MAX).trim();
}

/** The booking's values for a WhatsApp message: the SMS ones, plus what a technician needs. */
export type WhatsAppFacts = SmsFacts & {
  /** The service in the reader's language. */
  service: string;
  /** The booking's area, or its city. */
  area: string;
  /** The technician's job page. */
  jobLink: string;
};

/** The body values `{{1}}…` in the order of the suggested texts (05 §3.3), or null when the booking can't fill them. */
export function whatsAppValues(template: WhatsAppTemplate, f: WhatsAppFacts): string[] | null {
  switch (template) {
    case "booking_confirmed":
      return [f.code, smsDate(f.date), SLOTS[f.slot], f.link];
    case "technician_assigned":
      if (!f.mechanicName || !f.mechanicPhone || !f.otp) return null;
      return [whatsAppText(f.mechanicName, "Technician"), smsPhone(f.mechanicPhone), f.code, f.otp];
    case "on_the_way":
      if (!f.mechanicName) return null;
      return [whatsAppText(f.mechanicName, "Technician"), f.code];
    case "job_completed":
      return [f.code, `₹${smsAmount(f.totalDuePaise)}`];
    case "revisit_approved":
      return [f.code, smsDate(f.date), SLOTS[f.slot]];
    case "partner_job_assigned":
      return [f.code, whatsAppText(f.service, "Repair"), smsDate(f.date), SLOTS[f.slot], whatsAppText(f.area, "—"), f.jobLink];
    case "partner_job_rescheduled":
      return [f.code, smsDate(f.date), SLOTS[f.slot], f.jobLink];
    case "partner_job_cancelled":
      return [f.code, smsDate(f.date), SLOTS[f.slot]];
  }
}

/** The request body MSG91 expects (05 §3.2 shape; the values as `body_1…body_n`). */
export function whatsAppBody(number: string, template: Name, phone: string, values: string[]) {
  const components: Record<string, { type: "text"; value: string }> = {};
  values.forEach((value, i) => (components[`body_${i + 1}`] = { type: "text", value }));
  return {
    integrated_number: number,
    content_type: "template",
    payload: {
      messaging_product: "whatsapp",
      type: "template",
      template: {
        name: template.name,
        language: { code: template.language, policy: "deterministic" },
        to_and_components: [{ to: [msg91Mobile(phone)], components }],
      },
    },
  };
}

/** Sends one template message. Success: a 2xx with `status: "success"` and no `hasError`. Never throws. */
export async function sendWhatsAppTemplate(
  config: WhatsAppConfig,
  template: Name,
  phone: string,
  values: string[],
  { fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {},
): Promise<SmsResult> {
  let response: Response;
  try {
    response = await fetchImpl(MSG91_WHATSAPP_URL, {
      method: "POST",
      headers: { authkey: config.authKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(whatsAppBody(config.number, template, phone, values)),
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    return { ok: false, error: (error as { name?: unknown } | null)?.name === "TimeoutError" ? "timeout" : "network" };
  }
  const body = (await response.json().catch(() => null)) as { status?: unknown; hasError?: unknown; request_id?: unknown } | null;
  if (response.ok && body?.status === "success" && body.hasError !== true) {
    return { ok: true, ref: typeof body.request_id === "string" ? body.request_id.slice(0, 64) : null };
  }
  return { ok: false, error: `http_${response.status}${body?.hasError === true ? "_error" : ""}` };
}
