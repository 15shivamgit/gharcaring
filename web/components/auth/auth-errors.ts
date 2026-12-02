import type { Messages } from "@/lib/i18n/messages";
import type { AuthResult } from "@/lib/auth/client-api";
import { fmt } from "@/lib/i18n/format";

export type AuthStrings = Messages["auth"];

/** Translated message for a failed auth call. */
export function authErrorMessage(t: AuthStrings, result: Extract<AuthResult, { ok: false }>): string {
  if (result.error === "rateLimited") {
    return result.retryAfter
      ? fmt(t.errors.rateLimited, { seconds: result.retryAfter })
      : t.errors.rateLimitedShort;
  }
  return t.errors[result.error];
}

/** `+919876543210` → `+91 98765 43210` */
export function formatPhoneForDisplay(phoneE164: string): string {
  const d = phoneE164.replace(/^\+91/, "");
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}
