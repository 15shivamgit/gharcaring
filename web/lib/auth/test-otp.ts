/**
 * Fixed test OTP (ADR-030 §5, guides/01): no SMS is sent and the code is always `AUTH_TEST_OTP`.
 *
 * - Development / tests: enabled whenever `AUTH_TEST_OTP` is set.
 * - Production builds (staging before DLT approval): only if `AUTH_TEST_PHONES` lists the allowed
 *   numbers, so a forgotten env var can never open login for every phone.
 */
export type TestOtpConfig = { code: string; phones: ReadonlySet<string> | null };

export function getTestOtpConfig(env: NodeJS.ProcessEnv = process.env): TestOtpConfig | null {
  const code = env.AUTH_TEST_OTP?.trim();
  if (!code || !/^\d{6}$/.test(code)) return null;

  const list = (env.AUTH_TEST_PHONES ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.startsWith("+") ? p : `+91${p}`));

  if (env.NODE_ENV === "production" && list.length === 0) return null;
  return { code, phones: list.length > 0 ? new Set(list) : null };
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
