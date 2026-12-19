import { expect, test } from "@playwright/test";

/*
 * P8-T08: the uptime check answers with the database state; browser errors are taken only from our
 * own pages; the monitor's deeper check stays hidden without its key (none is set up in tests).
 */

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
