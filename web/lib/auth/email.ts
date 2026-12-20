/*
 * Sign-in e-mail addresses (P8-T16, ADR-038). Shared by the sign-in screen and the server.
 * Plain ASCII and at most 200 characters: the code's key (`sign-in-otp-<address>`) is stored in an
 * ASCII column of 255. `.invalid` addresses are refused — phone accounts carry a placeholder
 * `…@phone.gharcare.invalid`, which must never become a way in.
 */

export const LOGIN_EMAIL_MAX = 200;

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Trimmed, lower-case address, or null when it can't be used to sign in. */
export function normaliseLoginEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > LOGIN_EMAIL_MAX) return null;
  if (!EMAIL.test(email) || email.includes("..") || email.startsWith(".")) return null;
  if (email.endsWith(".invalid")) return null;
  return email;
}

/** True for the placeholder Better Auth needs on phone accounts (lib/auth/phone.ts). */
export function isPlaceholderEmail(email: string): boolean {
  return email.toLowerCase().endsWith(".invalid");
}
