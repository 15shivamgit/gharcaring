/**
 * Fixed test OTP (ADR-030 §5, guides/01): no SMS is sent and the code is always `AUTH_TEST_OTP`.
 *
 * - Development / tests: enabled whenever `AUTH_TEST_OTP` is set.
 * - Production builds (staging before DLT approval): only if `AUTH_TEST_PHONES` lists the allowed
 *   numbers, so a forgotten env var can never open login for every phone.
 * - E-mail codes (P8-T16): `AUTH_TEST_EMAILS` (`a@b.test`, or `*@example.test` for a domain). Empty
 *   means any address in development and none in a production build.
 */
export type TestOtpConfig = { code: string; phones: ReadonlySet<string> | null; emails: ReadonlySet<string> | null };

export function getTestOtpConfig(env: NodeJS.ProcessEnv = process.env): TestOtpConfig | null {
  const code = env.AUTH_TEST_OTP?.trim();
  if (!code || !/^\d{6}$/.test(code)) return null;

  const list = (env.AUTH_TEST_PHONES ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.startsWith("+") ? p : `+91${p}`));

  if (env.NODE_ENV === "production" && list.length === 0) return null;
  const emails = (env.AUTH_TEST_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return {
    code,
    phones: list.length > 0 ? new Set(list) : null,
    emails: emails.length > 0 || env.NODE_ENV === "production" ? new Set(emails) : null,
  };
}

/** This (lower-case) address gets the fixed test code instead of a real e-mail. */
export function isTestEmail(config: TestOtpConfig | null, email: string): boolean {
  if (!config) return false;
  if (config.emails === null) return true;
  for (const entry of config.emails) {
    if (entry.startsWith("*@") ? email.endsWith(entry.slice(1)) : entry === email) return true;
  }
  return false;
}

export function acceptsTestOtp(config: TestOtpConfig, phoneNumber: string, code: string): boolean {
  if (code !== config.code) return false;
  if (config.phones === null) return true;
  for (const entry of config.phones) {
    // A trailing `*` matches a prefix — for automated tests only (e.g. `+9199999*` in Playwright).
    if (entry.endsWith("*") ? phoneNumber.startsWith(entry.slice(0, -1)) : entry === phoneNumber) {
      return true;
    }
  }
  return false;
}
