import "server-only";
import { APIError } from "better-auth/api";
import { readOtpSmsConfig } from "./config";
import { sendTemplate } from "./msg91";
import { msg91Mobile } from "./templates";

/*
 * The login OTP by SMS (P1-T02, 05 §3): MSG91's Flow API with the DLT-approved OTP template, whose
 * one variable is `otp`. The approved text must end with the WebOTP line `@<domain> #<otp>` (e.g.
 * `@gharcare.in #123456`) so Android Chrome fills the code in by itself (P1-T03).
 *
 * Better Auth calls this from `sendOTP` (lib/auth/config.ts) after the per-number limit. Any
 * failure answers 503, which the sign-in screen shows as "We couldn't send the OTP"; the code and
 * the number are never logged.
 */

export const OTP_SMS_VAR = "otp";

function unavailable(code: "SMS_NOT_CONFIGURED" | "SMS_SEND_FAILED"): APIError {
  return new APIError("SERVICE_UNAVAILABLE", { message: "We couldn't send the OTP. Please try again.", code });
}

export async function sendOtpSms(phone: string, code: string, { fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {}): Promise<void> {
  const config = readOtpSmsConfig();
  if (!config) {
    console.error("[sms] sign-in code not sent: MSG91_AUTH_KEY / MSG91_TEMPLATE_ID are not set (P1-T02)");
    throw unavailable("SMS_NOT_CONFIGURED");
  }
  const result = await sendTemplate(config.authKey, config.templateId, msg91Mobile(phone), { [OTP_SMS_VAR]: code }, { fetchImpl });
  if (!result.ok) {
    console.error(`[sms] sign-in code not sent: ${result.error}`);
    throw unavailable("SMS_SEND_FAILED");
  }
}
