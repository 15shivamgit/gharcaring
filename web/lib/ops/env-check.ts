/*
 * Deploy settings check (P8-T10, guides/07 §2a): the env vars of a staging or production app,
 * checked against what that environment needs. It answers names and reasons only — never a value —
 * so its output can be pasted anywhere. Run by `pnpm env:check` (scripts/env-check.ts).
 */

export type EnvTarget = "production" | "staging";
export type EnvLevel = "error" | "warn";
export type EnvProblem = { key: string; level: EnvLevel; reason: string };
type Env = Record<string, string | undefined>;

const MIN_SECRET = 32;
const MIN_HEALTH_KEY = 24;
const MIN_WEBHOOK_SECRET = 16;
const STATUS_SMS = ["BOOKING_CONFIRMED", "TECHNICIAN_ASSIGNED", "ON_THE_WAY", "JOB_COMPLETED", "REVISIT_APPROVED", "PARTNER_WELCOME"] as const;

function url(value: string | undefined): URL | null {
  try {
    return value ? new URL(value) : null;
  } catch {
    return null;
  }
}

const isLocalHost = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost") || host.endsWith(".test");
const isAbsolutePath = (value: string) => value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);

export function checkEnv(env: Env, target: EnvTarget): EnvProblem[] {
  const out: EnvProblem[] = [];
  const v = (key: string) => (env[key] ?? "").trim();
  const error = (key: string, reason: string) => out.push({ key, level: "error", reason });
  const warn = (key: string, reason: string) => out.push({ key, level: "warn", reason });
  const prod = target === "production";

  // The site's address: https, a real host, and the right one for the environment.
  const site = url(v("NEXT_PUBLIC_SITE_URL"));
  if (!site) error("NEXT_PUBLIC_SITE_URL", "missing or not a URL");
  else {
    if (site.protocol !== "https:") error("NEXT_PUBLIC_SITE_URL", "must start with https://");
    if (isLocalHost(site.hostname)) error("NEXT_PUBLIC_SITE_URL", "points at a local address");
    if (prod && site.hostname.startsWith("staging.")) error("NEXT_PUBLIC_SITE_URL", "is the staging address");
    if (!prod && !site.hostname.startsWith("staging.")) warn("NEXT_PUBLIC_SITE_URL", "staging is expected on staging.<domain>");
    if (site.pathname !== "/" || site.search) warn("NEXT_PUBLIC_SITE_URL", "should be the bare origin, without a path");
  }
  const auth = url(v("BETTER_AUTH_URL"));
  if (!auth) error("BETTER_AUTH_URL", "missing or not a URL");
  else if (site && auth.origin !== site.origin) error("BETTER_AUTH_URL", "must be the same origin as NEXT_PUBLIC_SITE_URL");
  if (v("BETTER_AUTH_SECRET").length < MIN_SECRET) error("BETTER_AUTH_SECRET", `needs ${MIN_SECRET}+ random characters`);

  // Database: the hPanel database, not root.
  const db = url(v("DATABASE_URL"));
  if (!db || db.protocol !== "mysql:") error("DATABASE_URL", "missing or not mysql://");
  else {
    if (db.username === "root") error("DATABASE_URL", "uses the root user; use the app user");
    if (!db.password) error("DATABASE_URL", "has no password");
    if (prod && /staging/i.test(db.pathname)) error("DATABASE_URL", "names the staging database");
  }

  // Sign-in: real OTP SMS on production; the test OTP never.
  if (prod) {
    if (v("AUTH_TEST_OTP")) error("AUTH_TEST_OTP", "must be empty on production");
    if (v("AUTH_TEST_PHONES")) error("AUTH_TEST_PHONES", "must be empty on production");
    if (v("AUTH_TEST_EMAILS")) error("AUTH_TEST_EMAILS", "must be empty on production");
  } else if (v("AUTH_TEST_PHONES")) warn("AUTH_TEST_PHONES", "test sign-in is on for the listed numbers (remove once DLT works)");
  if (v("AUTH_RATE_LIMIT") === "off") error("AUTH_RATE_LIMIT", "sign-in rate limits are off (e2e only)");
  if (!v("MSG91_AUTH_KEY") || !v("MSG91_TEMPLATE_ID")) (prod ? error : warn)("MSG91_AUTH_KEY", "MSG91 key and OTP template id are needed to send sign-in codes");
  // Other sign-in methods (P8-T16, ADR-038): each all-or-nothing; missing ones only hide a button.
  const whatsapp = ["MSG91_WHATSAPP_NUMBER", "MSG91_WHATSAPP_OTP_TEMPLATE"].filter((k) => v(k));
  if (whatsapp.length === 1) error(whatsapp[0] === "MSG91_WHATSAPP_NUMBER" ? "MSG91_WHATSAPP_OTP_TEMPLATE" : "MSG91_WHATSAPP_NUMBER", "WhatsApp OTP needs both the number and the template");
  else if (whatsapp.length === 0) warn("MSG91_WHATSAPP_NUMBER", "no WhatsApp OTP button");
  if (Boolean(v("RESEND_API_KEY")) !== Boolean(v("EMAIL_FROM"))) error(v("RESEND_API_KEY") ? "EMAIL_FROM" : "RESEND_API_KEY", "e-mail sign-in needs both the Resend key and the sender");
  else if (!v("RESEND_API_KEY")) warn("RESEND_API_KEY", "no e-mail sign-in");
  else if (/@(example\.|resend\.dev)/i.test(v("EMAIL_FROM"))) error("EMAIL_FROM", "use an address on GharCare's verified domain");
  if (Boolean(v("GOOGLE_CLIENT_ID")) !== Boolean(v("GOOGLE_CLIENT_SECRET"))) error(v("GOOGLE_CLIENT_ID") ? "GOOGLE_CLIENT_SECRET" : "GOOGLE_CLIENT_ID", "Google sign-in needs both the client id and the secret");
  else if (!v("GOOGLE_CLIENT_ID")) warn("GOOGLE_CLIENT_ID", "no Google sign-in");
  const missingSms = STATUS_SMS.filter((t) => !v(`MSG91_TEMPLATE_${t}`));
  if (missingSms.length > 0) warn("MSG91_TEMPLATE_*", `status SMS off for: ${missingSms.join(", ").toLowerCase()}`);

  // Folders outside the deployed app.
  for (const key of ["UPLOADS_DIR", "BACKUP_DIR"]) {
    const dir = v(key);
    if (!dir) error(key, "missing");
    else if (!isAbsolutePath(dir)) warn(key, "use an absolute path outside the app folder (redeploys replace the app folder)");
  }

  // Cron and the uptime monitor.
  const cron = v("CRON_SECRET");
  if (cron.length < MIN_SECRET) error("CRON_SECRET", `needs ${MIN_SECRET}+ random characters (cron routes answer 503 without it)`);
  const health = v("HEALTH_CHECK_KEY");
  if (health.length < MIN_HEALTH_KEY) (prod ? error : warn)("HEALTH_CHECK_KEY", `needs ${MIN_HEALTH_KEY}+ characters for the uptime monitor`);
  else if (health === cron) error("HEALTH_CHECK_KEY", "must differ from CRON_SECRET");

  // Maps: two different keys, the browser one restricted to the domain.
  const browserKey = v("NEXT_PUBLIC_OLA_MAPS_API_KEY");
  const serverKey = v("OLA_MAPS_API_KEY");
  if (!browserKey) error("NEXT_PUBLIC_OLA_MAPS_API_KEY", "missing (no map on the address picker)");
  if (!serverKey) error("OLA_MAPS_API_KEY", "missing (no address search or routes)");
  if (browserKey && browserKey === serverKey) error("OLA_MAPS_API_KEY", "must be a second key, not the browser key");

  // Web push.
  if (!v("VAPID_PUBLIC_KEY") || !v("VAPID_PRIVATE_KEY")) error("VAPID_PUBLIC_KEY", "push keys missing (pnpm push:keys, one pair per environment)");
  const subject = v("VAPID_SUBJECT");
  if (!/^(mailto:|https:\/\/)/.test(subject) || subject.includes("example.com")) warn("VAPID_SUBJECT", "use mailto:<GharCare's support address>");

  // Payments: live keys only on production, test keys elsewhere.
  const keyId = v("RAZORPAY_KEY_ID");
  if (!keyId || !v("RAZORPAY_KEY_SECRET")) warn("RAZORPAY_KEY_ID", "online payments are off (cash / UPI only)");
  else if (prod) {
    if (!keyId.startsWith("rzp_live_")) error("RAZORPAY_KEY_ID", "production needs the live key (rzp_live_…)");
    if (v("RAZORPAY_LIVE") !== "on") error("RAZORPAY_LIVE", "must be on, or the live key is ignored");
  } else {
    if (!keyId.startsWith("rzp_test_")) error("RAZORPAY_KEY_ID", "staging must use a test key (rzp_test_…)");
    if (v("RAZORPAY_LIVE")) error("RAZORPAY_LIVE", "must be empty on staging");
  }
  if (keyId && v("RAZORPAY_WEBHOOK_SECRET").length < MIN_WEBHOOK_SECRET) error("RAZORPAY_WEBHOOK_SECRET", `needs the webhook's secret (${MIN_WEBHOOK_SECRET}+ characters)`);
  if (v("RAZORPAY_API_URL")) error("RAZORPAY_API_URL", "is for the e2e fake only");

  // Content and monitoring.
  if (prod && v("CMS_ALLOW_PLACEHOLDERS")) error("CMS_ALLOW_PLACEHOLDERS", "must be empty on production");
  if (!v("SENTRY_DSN")) warn("SENTRY_DSN", "errors are not reported");
  const sentryEnv = v("SENTRY_ENVIRONMENT");
  if (prod && sentryEnv && sentryEnv !== "production") error("SENTRY_ENVIRONMENT", "must be empty or production");
  if (!prod && sentryEnv !== "staging") warn("SENTRY_ENVIRONMENT", "set it to staging");
  if (prod && (!v("TWA_CUSTOMER_SHA256") || !v("TWA_PARTNER_SHA256"))) warn("TWA_CUSTOMER_SHA256", "Play apps show a browser bar until both fingerprints are set");

  return out;
}
