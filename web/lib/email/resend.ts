import "server-only";

/*
 * One e-mail through Resend's HTTPS API (P8-T16, 05 §11, ADR-038):
 *   POST https://api.resend.com/emails   Authorization: Bearer <key>, Idempotency-Key
 *   { from, to: [address], subject, text, html }  →  200 { id }
 * Settings are read at request time. Never throws; never logs the address or the content.
 */

export const RESEND_URL = "https://api.resend.com/emails";
export const EMAIL_TIMEOUT_MS = 10_000;

type Env = Record<string, string | undefined>;
export type EmailConfig = { apiKey: string; from: string };
export type EmailMessage = { to: string; subject: string; text: string; html: string; idempotencyKey: string };
export type EmailResult = { ok: true; id: string | null } | { ok: false; error: string };

/** `GharCare <no-reply@gharcare.in>` or a bare address; null while the key or the sender is missing. */
export function readEmailConfig(env: Env = process.env): EmailConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!apiKey || !from || !/^([^<>\r\n]{1,80} )?<?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(from)) return null;
  return { apiKey, from };
}

export async function sendEmail(message: EmailMessage, { fetchImpl = fetch, env = process.env }: { fetchImpl?: typeof fetch; env?: Env } = {}): Promise<EmailResult> {
  const config = readEmailConfig(env);
  if (!config) return { ok: false, error: "not_configured" };
  let response: Response;
  try {
    response = await fetchImpl(RESEND_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
        "idempotency-key": message.idempotencyKey,
      },
      body: JSON.stringify({ from: config.from, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    return { ok: false, error: (error as { name?: unknown } | null)?.name === "TimeoutError" ? "timeout" : "network" };
  }
  const body = (await response.json().catch(() => null)) as { id?: unknown; name?: unknown } | null;
  if (response.ok) return { ok: true, id: typeof body?.id === "string" ? body.id.slice(0, 64) : null };
  const name = typeof body?.name === "string" && /^[a-z_]{1,40}$/.test(body.name) ? `_${body.name}` : "";
  return { ok: false, error: `http_${response.status}${name}` };
}
