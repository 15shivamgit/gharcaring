import "server-only";
import { APIError } from "better-auth/api";
import { SMS_TIMEOUT_MS } from "./msg91";
import { msg91Mobile } from "./templates";

/*
 * The sign-in code on WhatsApp (P8-T16, 05 §3.2, ADR-038): MSG91's "Send WhatsApp Template" with the
 * Meta-approved authentication template. The code goes into the body variable and, when the template
 * has a Copy code button (`MSG91_WHATSAPP_OTP_BUTTON=on`), into the button too. Settings are read at
 * request time. Any failure answers 503 like the SMS; the code and the number are never logged.
 */

export const MSG91_WHATSAPP_URL = "https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/";

type Env = Record<string, string | undefined>;
export type WhatsAppOtpConfig = { authKey: string; number: string; template: string; language: string; button: boolean };

const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/;
const LANGUAGE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

/** Null until the auth key, the connected WhatsApp number and the template name are all set. */
export function readWhatsAppOtpConfig(env: Env = process.env): WhatsAppOtpConfig | null {
  const authKey = env.MSG91_AUTH_KEY?.trim();
  const number = env.MSG91_WHATSAPP_NUMBER?.trim().replace(/^\+/, "");
  const template = env.MSG91_WHATSAPP_OTP_TEMPLATE?.trim();
  if (!authKey || !number || !/^\d{10,15}$/.test(number) || !template || !TEMPLATE_NAME.test(template)) return null;
  const language = env.MSG91_WHATSAPP_OTP_LANGUAGE?.trim() || "en";
  return {
    authKey,
    number,
    template,
    language: LANGUAGE.test(language) ? language : "en",
    button: env.MSG91_WHATSAPP_OTP_BUTTON?.trim().toLowerCase() === "on",
  };
}

/** The request body MSG91 expects (exported for the unit test). */
export function whatsAppOtpBody(config: WhatsAppOtpConfig, phone: string, code: string) {
  const components: Record<string, { type: string; value: string; subtype?: string }> = {
    body_1: { type: "text", value: code },
  };
  if (config.button) components.button_1 = { subtype: "url", type: "text", value: code };
  return {
    integrated_number: config.number,
    content_type: "template",
    payload: {
      messaging_product: "whatsapp",
      type: "template",
      template: {
        name: config.template,
        language: { code: config.language, policy: "deterministic" },
        to_and_components: [{ to: [msg91Mobile(phone)], components }],
      },
    },
  };
}

function unavailable(code: "WHATSAPP_NOT_CONFIGURED" | "WHATSAPP_SEND_FAILED"): APIError {
  return new APIError("SERVICE_UNAVAILABLE", { message: "We couldn't send the OTP. Please try again.", code });
}

export async function sendOtpWhatsApp(phone: string, code: string, { fetchImpl = fetch, env = process.env }: { fetchImpl?: typeof fetch; env?: Env } = {}): Promise<void> {
  const config = readWhatsAppOtpConfig(env);
  if (!config) {
    console.error("[whatsapp] sign-in code not sent: MSG91_WHATSAPP_NUMBER / MSG91_WHATSAPP_OTP_TEMPLATE are not set (P8-T16)");
    throw unavailable("WHATSAPP_NOT_CONFIGURED");
  }
  let response: Response;
  try {
    response = await fetchImpl(MSG91_WHATSAPP_URL, {
      method: "POST",
      headers: { authkey: config.authKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(whatsAppOtpBody(config, phone, code)),
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const reason = (error as { name?: unknown } | null)?.name === "TimeoutError" ? "timeout" : "network";
    console.error(`[whatsapp] sign-in code not sent: ${reason}`);
    throw unavailable("WHATSAPP_SEND_FAILED");
  }
  const body = (await response.json().catch(() => null)) as { status?: unknown; hasError?: unknown } | null;
  if (response.ok && body?.status === "success" && body.hasError !== true) return;
  console.error(`[whatsapp] sign-in code not sent: http_${response.status}${body?.hasError === true ? "_error" : ""}`);
  throw unavailable("WHATSAPP_SEND_FAILED");
}
