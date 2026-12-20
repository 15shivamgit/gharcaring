import "server-only";
import { createHash } from "node:crypto";
import { APIError } from "better-auth/api";
import type { Locale } from "@/lib/i18n/config";
import { loadMessages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { sendEmail } from "./resend";

/*
 * The sign-in code by e-mail (P8-T16, 05 §11). Texts in messages `auth.email` (en + hi). Better Auth
 * calls this from `sendVerificationOTP` (lib/auth/config.ts) after the per-address limit. Any failure
 * answers 503, which the sign-in screen shows as "We couldn't send the code".
 */

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function buildOtpEmail(code: string, locale: Locale) {
  const t = (await loadMessages(locale)).auth.email;
  const minutes = fmt(t.valid, { minutes: 10 });
  const text = [fmt(t.intro, { code }), "", minutes, t.ignore, "", "GharCare"].join("\n");
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;background:#f9f3ea;font-family:Arial,sans-serif;color:#17283d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px">
<tr><td style="padding:28px 28px 8px;font-size:20px;font-weight:bold;color:#0b2b50">GharCare</td></tr>
<tr><td style="padding:8px 28px;font-size:16px;line-height:24px">${escapeHtml(t.heading)}</td></tr>
<tr><td style="padding:12px 28px"><div style="font-family:'Courier New',monospace;font-size:32px;letter-spacing:8px;font-weight:bold;color:#0b2b50">${escapeHtml(code)}</div></td></tr>
<tr><td style="padding:8px 28px 4px;font-size:14px;line-height:20px;color:#475569">${escapeHtml(minutes)}</td></tr>
<tr><td style="padding:4px 28px 28px;font-size:14px;line-height:20px;color:#475569">${escapeHtml(t.ignore)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: t.subject, text, html };
}

export async function sendOtpEmail(email: string, code: string, locale: Locale, { send = sendEmail }: { send?: typeof sendEmail } = {}): Promise<void> {
  const message = await buildOtpEmail(code, locale);
  // Same address + same code → same key: Resend never delivers one code twice (keys live 24 h).
  const idempotencyKey = `otp-${createHash("sha256").update(`${email}\n${code}`).digest("hex")}`;
  const result = await send({ to: email, ...message, idempotencyKey });
  if (result.ok) return;
  console.error(`[email] sign-in code not sent: ${result.error}`);
  throw new APIError("SERVICE_UNAVAILABLE", { message: "We couldn't send the code. Please try again.", code: "EMAIL_SEND_FAILED" });
}
