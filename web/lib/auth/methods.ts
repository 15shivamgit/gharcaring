import { readEmailConfig } from "@/lib/email/resend";
import { readWhatsAppOtpConfig } from "@/lib/sms/whatsapp";
import { getTestOtpConfig } from "./test-otp";

/*
 * Which extra sign-in methods the screen offers (P8-T16, ADR-038), read at request time: each only
 * when it is set up on this server. In test-OTP mode WhatsApp and e-mail are offered too (nothing is
 * sent; the fixed code works). SMS is always offered.
 */

type Env = Record<string, string | undefined>;
export type SignInMethods = { whatsapp: boolean; email: boolean; google: boolean };

export function readGoogleConfig(env: Env = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function signInMethods(env: Env = process.env): SignInMethods {
  const test = getTestOtpConfig(env as NodeJS.ProcessEnv);
  return {
    whatsapp: readWhatsAppOtpConfig(env) !== null || test !== null,
    email: readEmailConfig(env) !== null || (test !== null && (test.emails === null || test.emails.size > 0)),
    google: readGoogleConfig(env) !== null,
  };
}
