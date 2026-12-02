/**
 * Tiny browser client for Better Auth's phone OTP endpoints (plain fetch — no auth SDK
 * in the bundle). Requests from the browser are rate-limited by Better Auth (per IP).
 */

export type AuthErrorKey =
  | "invalidPhone"
  | "invalidOtp"
  | "expiredOtp"
  | "tooManyAttempts"
  | "rateLimited"
  | "sendFailed"
  | "verifyFailed"
  | "network";

export type AuthResult = { ok: true } | { ok: false; error: AuthErrorKey; retryAfter?: number };

const CODE_TO_KEY: Record<string, AuthErrorKey> = {
  INVALID_PHONE_NUMBER: "invalidPhone",
  INVALID_OTP: "invalidOtp",
  OTP_EXPIRED: "expiredOtp",
  OTP_NOT_FOUND: "expiredOtp",
  TOO_MANY_ATTEMPTS: "tooManyAttempts",
};

async function post(path: string, body: object, fallback: AuthErrorKey): Promise<AuthResult> {
  let res: Response;
  try {
    res = await fetch(`/api/auth${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, error: "network" };
  }
  if (res.ok) return { ok: true };
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("X-Retry-After"));
    return { ok: false, error: "rateLimited", retryAfter: retryAfter > 0 ? retryAfter : undefined };
  }
  const data = (await res.json().catch(() => ({}))) as { code?: string };
  return { ok: false, error: (data.code && CODE_TO_KEY[data.code]) || fallback };
}

export function sendOtp(phoneNumber: string): Promise<AuthResult> {
  return post("/phone-number/send-otp", { phoneNumber }, "sendFailed");
}

export function verifyOtp(phoneNumber: string, code: string): Promise<AuthResult> {
  return post("/phone-number/verify", { phoneNumber, code }, "verifyFailed");
}

/** Where the login steps keep the number between pages (never in the URL or server logs). */
export const LOGIN_PHONE_KEY = "gharcare.login.phone";
export const LOGIN_SENT_AT_KEY = "gharcare.login.sentAt";
