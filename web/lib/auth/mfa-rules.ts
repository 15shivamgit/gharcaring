/*
 * Staff two-step sign-in rules (P8-T04, guides/05 §4.1). Pure: shared by the auth config, the
 * session reader, the guards and the screens.
 */

/** How long the challenge after the phone OTP lasts (the two-factor plugin's default). */
export const MFA_CHALLENGE_SECONDS = 10 * 60;
export const MFA_BACKUP_CODES = 10;
export const MFA_ISSUER = "GharCare Admin";

/** The endpoints that create a session only after a code or a backup code. */
export const MFA_SESSION_PATHS: ReadonlySet<string> = new Set(["/two-factor/verify-totp", "/two-factor/verify-backup-code"]);

/** The two-factor plugin's browser endpoints GharCare doesn't use (enrolment runs in server actions). */
export const MFA_DISABLED_PATHS = [
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
] as const;

export type MfaState = "passed" | "enrol" | "relogin";

/**
 * What a signed-in user still owes: nothing (not staff, or the session passed the step), the
 * enrolment (no authenticator yet), or a fresh sign-in (enrolled, but this session didn't pass).
 */
export function mfaState(role: string | null, twoFactorEnabled: boolean, mfaVerifiedAt: Date | null): MfaState {
  if (role !== "admin" || mfaVerifiedAt) return "passed";
  return twoFactorEnabled ? "relogin" : "enrol";
}

/** The key from an `otpauth://totp/…?secret=…` URI, in groups of four for typing. */
export function totpKeyFromUri(uri: string): string | null {
  let secret: string | null;
  try {
    secret = new URL(uri).searchParams.get("secret");
  } catch {
    return null;
  }
  return secret ? secret.toUpperCase().replace(/(.{4})(?=.)/g, "$1 ") : null;
}

/** `databaseHooks.session.create.before`: only sessions the two-factor plugin creates pass the step. */
export function markMfaSession<S extends object>(session: S, path: string | undefined): S & { mfaVerifiedAt: Date | null } {
  return { ...session, mfaVerifiedAt: path && MFA_SESSION_PATHS.has(path) ? new Date() : null };
}

/** A 6-digit code; a backup code is letters/digits with an optional dash (the plugin's 10+ chars). */
export function cleanCode(input: string, kind: "totp" | "backup"): string | null {
  const value = input.replace(/\s+/g, "");
  if (kind === "totp") return /^\d{6}$/.test(value) ? value : null;
  return /^[A-Za-z0-9-]{8,32}$/.test(value) ? value : null;
}
