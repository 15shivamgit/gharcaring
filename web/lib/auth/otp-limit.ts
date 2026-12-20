import "server-only";
import { APIError } from "better-auth/api";
import { countTry } from "@/lib/services/rate-limit";

const HOUR = 60 * 60 * 1000;

/**
 * Sign-in codes per phone number (P8-T05, guides/05 §4): Better Auth limits sends per IP address
 * only, so one number could still be flooded with SMS from many addresses (and every SMS costs).
 * Counted in MySQL (`rate_limit`), so restarts don't reset it.
 */
export const OTP_SEND_LIMITS = { perHour: 5, perDay: 10 } as const;

/** Counts one code for `phone` (E.164) and answers 429 — "too many tries" on the sign-in screen — past either limit. */
export async function assertOtpSendAllowed(phone: string, now = Date.now()): Promise<void> {
  const hour = await countTry(`otp:phone:h:${phone}`, { now, windowMs: HOUR });
  const day = await countTry(`otp:phone:d:${phone}`, { now, windowMs: 24 * HOUR });
  if (hour > OTP_SEND_LIMITS.perHour || day > OTP_SEND_LIMITS.perDay) {
    throw new APIError("TOO_MANY_REQUESTS", { message: "Too many codes for this number. Try again later.", code: "OTP_SEND_LIMIT" });
  }
}

/** The same limits per e-mail address (P8-T16): every e-mail counts against the Resend quota. */
export async function assertEmailOtpSendAllowed(email: string, now = Date.now()): Promise<void> {
  const hour = await countTry(`otp:email:h:${email}`, { now, windowMs: HOUR });
  const day = await countTry(`otp:email:d:${email}`, { now, windowMs: 24 * HOUR });
  if (hour > OTP_SEND_LIMITS.perHour || day > OTP_SEND_LIMITS.perDay) {
    throw new APIError("TOO_MANY_REQUESTS", { message: "Too many codes for this address. Try again later.", code: "OTP_SEND_LIMIT" });
  }
}
