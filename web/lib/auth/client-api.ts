/**
 * Tiny browser client for Better Auth's sign-in endpoints — phone OTP (SMS / WhatsApp), e-mail OTP
 * and Google (plain fetch — no auth SDK in the bundle). Requests from the browser are rate-limited by
 * Better Auth (per IP).
 */

export type AuthErrorKey =
  | "invalidPhone"
  | "invalidOtp"
  | "expiredOtp"
  | "tooManyAttempts"
  | "rateLimited"
  | "sendFailed"
  | "verifyFailed"
  | "invalidEmail"
  | "sendEmailFailed"
  | "googleFailed"
  | "network";

/** `twoFactor`: the OTP was right, and the account (staff) still needs its authenticator code (P8-T04). */
export type AuthResult = { ok: true; twoFactor?: boolean } | { ok: false; error: AuthErrorKey; retryAfter?: number };

const CODE_TO_KEY: Record<string, AuthErrorKey> = {
  INVALID_PHONE_NUMBER: "invalidPhone",
  INVALID_OTP: "invalidOtp",
  OTP_EXPIRED: "expiredOtp",
  OTP_NOT_FOUND: "expiredOtp",
  TOO_MANY_ATTEMPTS: "tooManyAttempts",
  INVALID_EMAIL: "invalidEmail",
};

async function request(path: string, body: object, headers: Record<string, string> = {}): Promise<Response | null> {
  try {
    return await fetch(`/api/auth${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    return null;
  }
}

async function post(path: string, body: object, fallback: AuthErrorKey, headers: Record<string, string> = {}): Promise<AuthResult> {
  const res = await request(path, body, headers);
  if (!res) return { ok: false, error: "network" };
  if (res.ok) {
    const data = (await res.json().catch(() => ({}))) as { twoFactorRedirect?: boolean };
    return data.twoFactorRedirect ? { ok: true, twoFactor: true } : { ok: true };
  }
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("X-Retry-After"));
    return { ok: false, error: "rateLimited", retryAfter: retryAfter > 0 ? retryAfter : undefined };
  }
  const data = (await res.json().catch(() => ({}))) as { code?: string };
  return { ok: false, error: (data.code && CODE_TO_KEY[data.code]) || fallback };
}

/** The phone code by SMS, or on WhatsApp (header read by `sendOTP` in lib/auth/config.ts). */
export function sendOtp(phoneNumber: string, channel: PhoneChannel = "sms"): Promise<AuthResult> {
  return post("/phone-number/send-otp", { phoneNumber }, "sendFailed", channel === "whatsapp" ? { "x-otp-channel": "whatsapp" } : {});
}

export type PhoneChannel = "sms" | "whatsapp";
export type LoginMethod = PhoneChannel | "email";

/** The e-mail code (P8-T16); `locale` picks the e-mail's language. */
export function sendEmailOtp(email: string, locale: string): Promise<AuthResult> {
  return post("/email-otp/send-verification-otp", { email, type: "sign-in" }, "sendEmailFailed", { "x-gharcare-locale": locale });
}

export function verifyEmailOtp(email: string, otp: string): Promise<AuthResult> {
  return post("/sign-in/email-otp", { email, otp }, "verifyFailed");
}

/**
 * "Continue with Google": Better Auth answers Google's consent URL; the browser goes there and comes
 * back to `callbackURL` (same-site paths only — Better Auth checks them against the trusted origins).
 */
export async function startGoogleSignIn(callbackURL: string, errorCallbackURL: string): Promise<{ ok: true; url: string } | { ok: false; error: AuthErrorKey }> {
  const res = await request("/sign-in/social", { provider: "google", callbackURL, errorCallbackURL, disableRedirect: true });
  if (!res) return { ok: false, error: "network" };
  if (res.status === 429) return { ok: false, error: "rateLimited" };
  const data = (await res.json().catch(() => ({}))) as { url?: unknown };
  return res.ok && typeof data.url === "string" && data.url.startsWith("https://accounts.google.com/") ? { ok: true, url: data.url } : { ok: false, error: "googleFailed" };
}

export function verifyOtp(phoneNumber: string, code: string): Promise<AuthResult> {
  return post("/phone-number/verify", { phoneNumber, code }, "verifyFailed");
}

export type TwoFactorErrorKey = "invalidCode" | "restart" | "locked" | "rateLimited" | "failed" | "network";
export type TwoFactorResult = { ok: true } | { ok: false; error: TwoFactorErrorKey };

const TWO_FACTOR_CODE_TO_KEY: Record<string, TwoFactorErrorKey> = {
  INVALID_CODE: "invalidCode",
  INVALID_BACKUP_CODE: "invalidCode",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "restart",
  INVALID_TWO_FACTOR_COOKIE: "restart",
  ACCOUNT_TEMPORARILY_LOCKED: "locked",
};

/**
 * Staff two-step sign-in (P8-T04): the authenticator code or a backup code for the challenge the
 * phone OTP started. Success sets the session cookie.
 */
export async function verifyTwoFactor(kind: "totp" | "backup", code: string): Promise<TwoFactorResult> {
  let res: Response;
  try {
    res = await fetch(`/api/auth/two-factor/${kind === "totp" ? "verify-totp" : "verify-backup-code"}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, error: "network" };
  }
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => ({}))) as { code?: string };
  const known = data.code ? TWO_FACTOR_CODE_TO_KEY[data.code] : undefined;
  if (known) return { ok: false, error: known };
  return { ok: false, error: res.status === 429 ? "rateLimited" : "failed" };
}

/** Where the login steps keep the number between pages (never in the URL or server logs). */
export const LOGIN_PHONE_KEY = "gharcare.login.phone";
export const LOGIN_SENT_AT_KEY = "gharcare.login.sentAt";
/** The e-mail address and the method of the last code sent (P8-T16). */
export const LOGIN_EMAIL_KEY = "gharcare.login.email";
export const LOGIN_METHOD_KEY = "gharcare.login.method";
