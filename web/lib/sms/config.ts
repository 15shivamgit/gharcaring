import type { Locale } from "@/lib/i18n/config";
import { SMS_TEMPLATES, type SmsTemplate } from "./templates";

/*
 * MSG91 settings for status SMS (P6-T10, 05 §3.1), read from the environment at request time
 * (server only; changing them needs no rebuild):
 *   MSG91_AUTH_KEY                      — the account's auth key (also used by the login OTP)
 *   MSG91_TEMPLATE_<KEY>                — MSG91's template id for the English DLT template
 *   MSG91_TEMPLATE_<KEY>_HI (optional)  — the Hindi one, for customers who use the app in Hindi
 * <KEY> is the template in capitals: BOOKING_CONFIRMED, TECHNICIAN_ASSIGNED, ON_THE_WAY,
 * JOB_COMPLETED, PARTNER_WELCOME. No auth key → SMS is off; no id → that template is off.
 */

type Env = Record<string, string | undefined>;
export type SmsConfig = { authKey: string; templates: Partial<Record<SmsTemplate, { en: string; hi: string | null }>> };

const TEMPLATE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function templateEnvName(template: SmsTemplate): string {
  return `MSG91_TEMPLATE_${template.toUpperCase()}`;
}

function idFrom(value: string | undefined): string | null {
  const id = value?.trim();
  return id && TEMPLATE_ID.test(id) ? id : null;
}

export function readSmsConfig(env: Env = process.env): SmsConfig | null {
  const authKey = env.MSG91_AUTH_KEY?.trim();
  if (!authKey) return null;
  const templates: SmsConfig["templates"] = {};
  for (const template of SMS_TEMPLATES) {
    const en = idFrom(env[templateEnvName(template)]);
    if (en) templates[template] = { en, hi: idFrom(env[`${templateEnvName(template)}_HI`]) };
  }
  return { authKey, templates };
}

/** The template id for this reader's language (Hindi falls back to English), or null when it is off. */
export function smsTemplateId(config: SmsConfig | null, template: SmsTemplate, locale: Locale): string | null {
  const ids = config?.templates[template];
  if (!ids) return null;
  return locale === "hi" && ids.hi ? ids.hi : ids.en;
}

/**
 * The login OTP's MSG91 settings (P1-T02, 05 §3): the shared auth key and `MSG91_TEMPLATE_ID`, the
 * MSG91 template id of the DLT-approved OTP template (one variable, `otp`). Null while either is
 * missing — then no sign-in code can be sent (development and e2e use the test OTP instead).
 */
export function readOtpSmsConfig(env: Env = process.env): { authKey: string; templateId: string } | null {
  const authKey = env.MSG91_AUTH_KEY?.trim();
  const templateId = idFrom(env.MSG91_TEMPLATE_ID);
  return authKey && templateId ? { authKey, templateId } : null;
}

/** This template can be sent here (auth key and its id are set). */
export function smsReady(template: SmsTemplate, env: Env = process.env): boolean {
  return smsTemplateId(readSmsConfig(env), template, "en") !== null;
}
