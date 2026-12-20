import { describe, expect, it } from "vitest";
import { checkEnv } from "./env-check";

// P8-T10 (guides/07 §2a): the deploy settings check — names and reasons, never values.

const S32 = "a".repeat(32);
const PROD = {
  NEXT_PUBLIC_SITE_URL: "https://gharcare.in",
  BETTER_AUTH_URL: "https://gharcare.in",
  BETTER_AUTH_SECRET: S32,
  DATABASE_URL: "mysql://app:pw@localhost:3306/gharcare_prod",
  MSG91_AUTH_KEY: "k",
  MSG91_TEMPLATE_ID: "t",
  MSG91_TEMPLATE_BOOKING_CONFIRMED: "1",
  MSG91_TEMPLATE_TECHNICIAN_ASSIGNED: "1",
  MSG91_TEMPLATE_ON_THE_WAY: "1",
  MSG91_TEMPLATE_JOB_COMPLETED: "1",
  MSG91_TEMPLATE_REVISIT_APPROVED: "1",
  MSG91_TEMPLATE_PARTNER_WELCOME: "1",
  MSG91_WHATSAPP_NUMBER: "919800000000",
  MSG91_WHATSAPP_OTP_TEMPLATE: "gharcare_login_otp",
  RESEND_API_KEY: "re_x",
  EMAIL_FROM: "GharCare <no-reply@gharcare.in>",
  GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "g",
  UPLOADS_DIR: "/home/u1/gharcare-files/prod",
  BACKUP_DIR: "/home/u1/gharcare-backups/prod",
  CRON_SECRET: S32,
  HEALTH_CHECK_KEY: "h".repeat(24),
  NEXT_PUBLIC_OLA_MAPS_API_KEY: "browser",
  OLA_MAPS_API_KEY: "server",
  VAPID_PUBLIC_KEY: "pub",
  VAPID_PRIVATE_KEY: "priv",
  VAPID_SUBJECT: "mailto:support@gharcare.in",
  RAZORPAY_KEY_ID: "rzp_live_abc",
  RAZORPAY_KEY_SECRET: "s",
  RAZORPAY_WEBHOOK_SECRET: "w".repeat(16),
  RAZORPAY_LIVE: "on",
  SENTRY_DSN: "https://k@o1.ingest.sentry.io/1",
  TWA_CUSTOMER_SHA256: "AA",
  TWA_PARTNER_SHA256: "BB",
};
const STAGING = {
  ...PROD,
  NEXT_PUBLIC_SITE_URL: "https://staging.gharcare.in",
  BETTER_AUTH_URL: "https://staging.gharcare.in",
  DATABASE_URL: "mysql://app:pw@localhost:3306/gharcare_staging",
  RAZORPAY_KEY_ID: "rzp_test_abc",
  RAZORPAY_LIVE: "",
  SENTRY_ENVIRONMENT: "staging",
};
const keys = (env: Record<string, string>, target: "production" | "staging") => checkEnv(env, target).map((p) => `${p.level} ${p.key}`);

describe("checkEnv", () => {
  it("a complete production / staging setup has nothing to say", () => {
    expect(checkEnv(PROD, "production")).toEqual([]);
    expect(checkEnv(STAGING, "staging")).toEqual([]);
  });

  it("never repeats a value", () => {
    const text = JSON.stringify(checkEnv({ ...PROD, CRON_SECRET: "short-secret-value", RAZORPAY_KEY_ID: "rzp_test_SECRETISH" }, "production"));
    expect(text).not.toContain("short-secret-value");
    expect(text).not.toContain("SECRETISH");
  });

  it("an empty environment: every required key is an error", () => {
    expect(keys({}, "production")).toEqual([
      "error NEXT_PUBLIC_SITE_URL",
      "error BETTER_AUTH_URL",
      "error BETTER_AUTH_SECRET",
      "error DATABASE_URL",
      "error MSG91_AUTH_KEY",
      "warn MSG91_WHATSAPP_NUMBER",
      "warn RESEND_API_KEY",
      "warn GOOGLE_CLIENT_ID",
      "warn MSG91_TEMPLATE_*",
      "error UPLOADS_DIR",
      "error BACKUP_DIR",
      "error CRON_SECRET",
      "error HEALTH_CHECK_KEY",
      "error NEXT_PUBLIC_OLA_MAPS_API_KEY",
      "error OLA_MAPS_API_KEY",
      "error VAPID_PUBLIC_KEY",
      "warn VAPID_SUBJECT",
      "warn RAZORPAY_KEY_ID",
      "warn SENTRY_DSN",
      "warn TWA_CUSTOMER_SHA256",
    ]);
    // Staging: MSG91 and the health key are warnings; Sentry should say staging.
    expect(keys({}, "staging")).toEqual(expect.arrayContaining(["warn MSG91_AUTH_KEY", "warn HEALTH_CHECK_KEY", "warn SENTRY_ENVIRONMENT"]));
  });

  it("the site address: https, not local, not staging on production, same origin for auth", () => {
    expect(keys({ ...PROD, NEXT_PUBLIC_SITE_URL: "not a url" }, "production")).toContain("error NEXT_PUBLIC_SITE_URL");
    expect(checkEnv({ ...PROD, NEXT_PUBLIC_SITE_URL: "http://localhost:3000", BETTER_AUTH_URL: "http://localhost:3000" }, "production").map((p) => p.reason)).toEqual([
      "must start with https://",
      "points at a local address",
    ]);
    expect(keys({ ...PROD, NEXT_PUBLIC_SITE_URL: "https://staging.gharcare.in" }, "production")).toEqual(["error NEXT_PUBLIC_SITE_URL", "error BETTER_AUTH_URL"]);
    expect(keys({ ...STAGING, NEXT_PUBLIC_SITE_URL: "https://gharcare.in/en", BETTER_AUTH_URL: "https://gharcare.in" }, "staging")).toEqual([
      "warn NEXT_PUBLIC_SITE_URL",
      "warn NEXT_PUBLIC_SITE_URL",
    ]);
    expect(keys({ ...PROD, NEXT_PUBLIC_SITE_URL: "https://app.test" , BETTER_AUTH_URL: "https://app.test" }, "production")).toEqual(["error NEXT_PUBLIC_SITE_URL"]);
  });

  it("the database: app user with a password, not the staging database", () => {
    expect(checkEnv({ ...PROD, DATABASE_URL: "mysql://root@localhost/gharcare_staging" }, "production").map((p) => p.reason)).toEqual([
      "uses the root user; use the app user",
      "has no password",
      "names the staging database",
    ]);
    expect(keys({ ...PROD, DATABASE_URL: "postgres://a:b@h/db" }, "production")).toEqual(["error DATABASE_URL"]);
  });

  it("test sign-in: an error on production, a warning on staging; rate limits stay on", () => {
    expect(keys({ ...PROD, AUTH_TEST_OTP: "123456", AUTH_TEST_PHONES: "9999900001", AUTH_RATE_LIMIT: "off" }, "production")).toEqual([
      "error AUTH_TEST_OTP",
      "error AUTH_TEST_PHONES",
      "error AUTH_RATE_LIMIT",
    ]);
    expect(keys({ ...STAGING, AUTH_TEST_PHONES: "9999900001" }, "staging")).toEqual(["warn AUTH_TEST_PHONES"]);
    expect(keys({ ...PROD, AUTH_TEST_EMAILS: "*@example.test" }, "production")).toEqual(["error AUTH_TEST_EMAILS"]);
    expect(keys({ ...STAGING, AUTH_TEST_EMAILS: "*@example.test" }, "staging")).toEqual([]);
  });

  it("WhatsApp, e-mail and Google sign-in: both halves or neither; a real sender", () => {
    expect(keys({ ...PROD, MSG91_WHATSAPP_OTP_TEMPLATE: "" }, "production")).toEqual(["error MSG91_WHATSAPP_OTP_TEMPLATE"]);
    expect(keys({ ...PROD, MSG91_WHATSAPP_NUMBER: "" }, "production")).toEqual(["error MSG91_WHATSAPP_NUMBER"]);
    expect(keys({ ...PROD, EMAIL_FROM: "" }, "production")).toEqual(["error EMAIL_FROM"]);
    expect(keys({ ...PROD, RESEND_API_KEY: "" }, "production")).toEqual(["error RESEND_API_KEY"]);
    expect(keys({ ...PROD, EMAIL_FROM: "onboarding@resend.dev" }, "production")).toEqual(["error EMAIL_FROM"]);
    expect(keys({ ...PROD, GOOGLE_CLIENT_SECRET: "" }, "production")).toEqual(["error GOOGLE_CLIENT_SECRET"]);
    expect(keys({ ...PROD, GOOGLE_CLIENT_ID: "" }, "production")).toEqual(["error GOOGLE_CLIENT_ID"]);
  });

  it("status SMS, folders, cron and health keys", () => {
    const { MSG91_TEMPLATE_ON_THE_WAY: _, ...noSms } = PROD;
    expect(checkEnv(noSms, "production")).toEqual([{ key: "MSG91_TEMPLATE_*", level: "warn", reason: "status SMS off for: on_the_way" }]);
    expect(keys({ ...PROD, UPLOADS_DIR: "../.uploads", BACKUP_DIR: "D:\\backups" }, "production")).toEqual(["warn UPLOADS_DIR"]);
    expect(keys({ ...PROD, HEALTH_CHECK_KEY: S32 }, "production")).toEqual(["error HEALTH_CHECK_KEY"]);
  });

  it("maps keys differ; push keys and subject", () => {
    expect(keys({ ...PROD, OLA_MAPS_API_KEY: "browser" }, "production")).toEqual(["error OLA_MAPS_API_KEY"]);
    expect(keys({ ...PROD, VAPID_PRIVATE_KEY: "", VAPID_SUBJECT: "mailto:support@example.com" }, "production")).toEqual(["error VAPID_PUBLIC_KEY", "warn VAPID_SUBJECT"]);
  });

  it("payments: live only on production, test on staging, webhook secret, no fake API", () => {
    expect(keys({ ...PROD, RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_LIVE: "" }, "production")).toEqual(["error RAZORPAY_KEY_ID", "error RAZORPAY_LIVE"]);
    expect(keys({ ...STAGING, RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_LIVE: "on" }, "staging")).toEqual(["error RAZORPAY_KEY_ID", "error RAZORPAY_LIVE"]);
    expect(keys({ ...PROD, RAZORPAY_WEBHOOK_SECRET: "short", RAZORPAY_API_URL: "http://127.0.0.1:3299" }, "production")).toEqual([
      "error RAZORPAY_WEBHOOK_SECRET",
      "error RAZORPAY_API_URL",
    ]);
    expect(keys({ ...PROD, RAZORPAY_KEY_SECRET: "" }, "production")).toEqual(["warn RAZORPAY_KEY_ID"]);
  });

  it("placeholders, Sentry environment, Play fingerprints", () => {
    expect(keys({ ...PROD, CMS_ALLOW_PLACEHOLDERS: "on", SENTRY_ENVIRONMENT: "staging", TWA_PARTNER_SHA256: "" }, "production")).toEqual([
      "error CMS_ALLOW_PLACEHOLDERS",
      "error SENTRY_ENVIRONMENT",
      "warn TWA_CUSTOMER_SHA256",
    ]);
    expect(keys({ ...PROD, SENTRY_ENVIRONMENT: "production" }, "production")).toEqual([]);
    expect(keys({ ...STAGING, CMS_ALLOW_PLACEHOLDERS: "on", TWA_CUSTOMER_SHA256: "" }, "staging")).toEqual([]);
  });
});
