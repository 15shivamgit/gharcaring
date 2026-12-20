import { defineConfig, devices } from "@playwright/test";
import { E2E_RAZORPAY } from "./tests/e2e/razorpay-test-keys";

const PORT = 3200;
// Locally we use the installed Chrome; CI installs Playwright's Chromium.
const channel = process.env.CI ? undefined : "chrome";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  // Login flows hit MySQL + server actions; more than 2 workers on a laptop/CI runner causes timeouts.
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  // Low-end CI runners / busy dev machines need more than the 5 s default.
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], channel }, testIgnore: /(feature-flags|consent|admin-tokens|admin-faqs|admin-banners|admin-hero-slides|admin-menus|admin-theme|admin-promos|admin-redirects)\.spec\.ts/ },
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel }, testIgnore: /(feature-flags|consent|admin-tokens|admin-faqs|admin-banners|admin-hero-slides|admin-menus|admin-theme|admin-promos|admin-redirects)\.spec\.ts/ },
    // Site-wide switches (AC-T07: auto-dispatch off, maintenance mode) would break tests running at the
    // same time, so they run alone, after everything else. On its own: `playwright test --project=flags --no-deps`.
    { name: "flags", use: { ...devices["Desktop Chrome"], channel }, testMatch: /feature-flags\.spec\.ts/, dependencies: ["mobile", "desktop"] },
    // A re-consent publish (AC-T11) puts the sheet in front of every customer and partner: last of all.
    // On its own: `playwright test --project=consent --no-deps`.
    { name: "consent", use: { ...devices["Desktop Chrome"], channel }, testMatch: /consent\.spec\.ts/, dependencies: ["flags"] },
    // The warranty days and the built-in Terms page (AC-T24) are site-wide too: after the consent run.
    // On its own: `playwright test --project=tokens --no-deps`.
    { name: "tokens", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-tokens\.spec\.ts/, dependencies: ["consent"] },
    // FAQs and testimonials (AC-T12) are site-wide as well (the support spec reads the FAQ page).
    // On its own: `playwright test --project=faqs --no-deps`.
    { name: "faqs", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-faqs\.spec\.ts/, dependencies: ["tokens"] },
    // A live banner (AC-T13) shows on every page of its placement: after the FAQs run.
    // On its own: `playwright test --project=banners --no-deps`.
    { name: "banners", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-banners\.spec\.ts/, dependencies: ["faqs"] },
    // Live hero slides (AC-T18) replace every visitor's home hero: after the banners run.
    // On its own: `playwright test --project=slides --no-deps`.
    { name: "slides", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-hero-slides\.spec\.ts/, dependencies: ["banners"] },
    // A published menu (AC-T19) changes every page's header or footer: after the slides run.
    // On its own: `playwright test --project=menus --no-deps`.
    { name: "menus", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-menus\.spec\.ts/, dependencies: ["slides"] },
    // The theme (AC-T20) recolours every page: after the menus run.
    // On its own: `playwright test --project=theme --no-deps`.
    { name: "theme", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-theme\.spec\.ts/, dependencies: ["menus"] },
    // The announcement bar, popups and the cookie banner (AC-T22) show on every page: after the theme run.
    // On its own: `playwright test --project=promos --no-deps`.
    { name: "promos", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-promos\.spec\.ts/, dependencies: ["theme"] },
    // AC-T21 renames the AC Repair service (its addresses change site-wide) and back: after the promos run.
    // On its own: `playwright test --project=redirects --no-deps`.
    { name: "redirects", use: { ...devices["Desktop Chrome"], channel }, testMatch: /admin-redirects\.spec\.ts/, dependencies: ["promos"] },
    // Lighthouse budgets (P8-T06, guides/04): last, with nothing else loading the machine.
    // On its own: `pnpm perf:audit` (= `playwright test --project=perf --no-deps`).
    { name: "perf", testDir: "tests/perf", use: { ...devices["Desktop Chrome"], channel }, dependencies: ["redirects"] },
  ],
  // Tests run against the production build (service worker on, like real users).
  webServer: [
    {
      // A fake Razorpay Orders API (P7-T02): online payments without a network or real keys.
      command: "node tests/e2e/fake-razorpay.mjs",
      url: `http://127.0.0.1:${E2E_RAZORPAY.port}/health`,
      reuseExistingServer: !process.env.CI,
      env: { RAZORPAY_KEY_ID: E2E_RAZORPAY.keyId, RAZORPAY_KEY_SECRET: E2E_RAZORPAY.secret, FAKE_RAZORPAY_PORT: String(E2E_RAZORPAY.port) },
    },
    {
      command: `pnpm start -p ${PORT}`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      // Login e2e (tests/e2e/login.spec.ts): fixed OTP for a test-only number range, no rate limit.
      env: {
        AUTH_TEST_OTP: "123456",
        AUTH_TEST_PHONES: "+9199999*",
        // E-mail and Google sign-in (tests/e2e/sign-in-methods.spec.ts, P8-T16): test addresses get the
        // fixed code and no mail; the Google values are made up, and the test stops at Google's URL.
        AUTH_TEST_EMAILS: "*@e2e.gharcare.test",
        GOOGLE_CLIENT_ID: "e2e-google-client.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "e2e-google-secret-not-real",
        AUTH_RATE_LIMIT: "off",
        BETTER_AUTH_URL: `http://localhost:${PORT}`,
        // Production builds require an explicit upload folder (lib/files/storage.ts).
        UPLOADS_DIR: "../.uploads/e2e",
        // The weekly db-backup cron (tests/e2e/monitoring.spec.ts); git-ignored like the uploads.
        BACKUP_DIR: "../.backups/e2e",
        // Cron routes (tests/e2e/partner-location.spec.ts). A test value; production sets its own in hPanel.
        CRON_SECRET: "e2e-cron-secret-for-tests-only-000000",
        // Web Push (tests/e2e/push.spec.ts): a key pair made for these tests only, used nowhere else.
        // Production makes its own with `pnpm push:keys` (hPanel). The tests never send a real push.
        VAPID_PUBLIC_KEY: "BEkYQsk8LQ8uMOUBpUGdy26JsP3uNwtBgxOyUaf_YPXWcyNQFxpgKcTqH62M_4oFIrVrBYfa1bx2zKuPq3uRtKE",
        VAPID_PRIVATE_KEY: "UopPSpT4C4LOeISGzyoh0l0gabyqnVfSwqbK56s9lmc",
        VAPID_SUBJECT: "mailto:e2e@gharcare.invalid",
        // Pay online (P7-T02): e2e-only test keys and the fake API above. Overrides any key in .env.local.
        RAZORPAY_KEY_ID: E2E_RAZORPAY.keyId,
        RAZORPAY_KEY_SECRET: E2E_RAZORPAY.secret,
        RAZORPAY_WEBHOOK_SECRET: E2E_RAZORPAY.webhookSecret,
        RAZORPAY_API_URL: `http://127.0.0.1:${E2E_RAZORPAY.port}/v1`,
        RAZORPAY_LIVE: "",
        // Play Store asset links (P7-T11): a made-up fingerprint for the customer app only.
        TWA_CUSTOMER_SHA256: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
        TWA_PARTNER_SHA256: "",
      },
    },
  ],
});
