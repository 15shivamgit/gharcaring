import { expect, test } from "@playwright/test";
import { loginWithTestOtp } from "./helpers";

/*
 * P8-T08: the uptime check answers with the database state; browser errors are taken only from our
 * own pages; the monitor's deeper check stays hidden without its key (none is set up in tests).
 * P8-T09: the weekly backup cron writes a file and shows on Integrations health.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const DEMO_ADMIN = "9999900001"; // super admin (seed --demo)

test("health check and error intake", async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");

  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(health.headers()["cache-control"]).toContain("no-store");
  expect(await health.json()).toMatchObject({ ok: true, service: "gharcare-web", db: "up" });

  expect((await request.get("/api/health/checks?key=anything")).status()).toBe(404);

  // From one of our pages (same origin) a report is taken; from elsewhere it is refused.
  await page.goto("/en");
  const fromPage = await page.evaluate(async () => {
    const r = await fetch("/api/client-errors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "error", type: "Error", message: "e2e drill", path: "/en" }) });
    return r.status;
  });
  expect(fromPage).toBe(204);
  const crossSite = await request.post("/api/client-errors", { headers: { origin: "https://evil.example", "content-type": "application/json" }, data: { kind: "error", type: "Error", message: "x", path: "/" } });
  expect(crossSite.status()).toBe(403);
});

test("the weekly backup cron writes a file and its line turns green", async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.slow();

  expect((await request.get("/api/cron/db-backup")).status()).toBe(401);
  const run = await request.get("/api/cron/db-backup", { headers: { "x-cron-secret": CRON_SECRET }, timeout: 120_000 });
  expect(run.status()).toBe(200);
  const body = (await run.json()) as { file: string; bytes: number; tables: number; rows: number };
  expect(body.file).toMatch(/^gharcare-\d{4}-\d{2}-\d{2}T\d{6}Z\.sql\.gz$/);
  expect(body.bytes).toBeGreaterThan(0);
  expect(body.tables).toBeGreaterThan(50);

  await loginWithTestOtp(page, DEMO_ADMIN);
  await page.goto("/en/admin/health");
  const job = page.getByTestId("health-cron").filter({ visible: true }).locator('[data-job="db-backup"]');
  await expect(job).toHaveAttribute("data-state", "green");
  await expect(job).toContainText("week");
});
