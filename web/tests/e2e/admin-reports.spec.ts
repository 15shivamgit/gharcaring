import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { expectNoSidewaysScroll, loginWithTestOtp, queryDb, staffMember } from "./helpers";

/*
 * P8-T14 (FR-D-15, 09 §6.7): Reports. Funnel events and map pins are written straight into
 * analytics_events (as /api/events would) for a service slug and a city of this run's own; the cron
 * route builds the funnel summary, as Hostinger's cron would every 15 minutes.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const TAG = randomUUID().replace(/-/g, "").slice(0, 8);
const SERVICE = `e2e-${TAG}`;
const CITY = `Rptnagar${TAG}`;

async function event(anon: string, name: string, props: Record<string, string | number>) {
  await queryDb("INSERT INTO analytics_events (anon_id, event, props) VALUES (?, ?, ?)", [`e2erpt${TAG}${anon}`.padEnd(20, "x"), name, JSON.stringify(props)]);
}

test.beforeAll(async ({ request }) => {
  const s = { service: SERVICE, locale: "en", source: "whatsapp" };
  for (const anon of ["a", "b", "c", "d"]) await event(anon, "service_viewed", s);
  for (const anon of ["a", "b", "c"]) await event(anon, "booking_step_viewed", { ...s, step: 1 });
  for (const anon of ["a", "b"]) await event(anon, "booking_step_viewed", { ...s, step: 2 });
  await event("a", "booking_step_viewed", { ...s, step: 3, city: CITY });
  await event("a", "booking_confirmed", { ...s, step: 3, city: CITY });
  for (const outcome of ["found", "found", "not_found"]) await event("p", "address_pin_set", { method: "search", outcome, city: CITY });
  await event("p", "maps_lookup_failed", { surface: "address_picker", outcome: "error", city: CITY, query_length: 8 });
  const run = await request.get("/api/cron/report-rollup", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(run.status()).toBe(200);
  expect(await run.json()).toMatchObject({ days: expect.any(Number) });
});

test.afterAll(async () => {
  await queryDb("DELETE FROM analytics_events WHERE anon_id LIKE ?", [`e2erpt${TAG}%`]);
  await queryDb("DELETE FROM funnel_daily WHERE service = ?", [SERVICE]);
});

test("the owner reads the funnel and the operations report", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await loginWithTestOtp(page, await staffMember("super_admin", [], "Report Owner"));
  // The sidebar (desktop); on a phone it sits behind "More", so open the address.
  if (testInfo.project.name === "mobile") await page.goto("/en/admin/reports");
  else await page.getByRole("link", { name: "Reports" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/en\/admin\/reports\/funnel$/);
  await expect(page.getByRole("heading", { level: 1, name: "Booking funnel" })).toBeVisible();

  await page.goto(`/en/admin/reports/funnel?service=${SERVICE}`);
  const table = page.getByTestId("funnel-table");
  const n = (stage: string) => table.locator(`tr[data-stage="${stage}"] [data-cell="n"]`);
  await expect(n("viewed")).toHaveText("4");
  await expect(n("step1")).toHaveText("3");
  await expect(n("step2")).toHaveText("2");
  await expect(n("step3")).toHaveText("1");
  await expect(n("confirmed")).toHaveText("1");
  await expect(table.locator('tr[data-stage="step1"] [data-cell="drop"]')).toHaveText("25%");
  await expect(page.getByTestId("funnel-sources").locator('tr[data-row="whatsapp"]')).toContainText("25%");
  await expect(page.getByTestId("funnel-updated")).toContainText(/Summary updated|aren't summarised yet/);
  // The language filter goes into the URL; this run's visitors were all in English.
  await page.getByRole("combobox", { name: "Language" }).selectOption("hi");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/lang=hi/);
  await page.goto(`/en/admin/reports/funnel?service=${SERVICE}&lang=hi`);
  await expect(page.getByTestId("funnel-empty")).toBeVisible();
  if (testInfo.project.name === "mobile") await expectNoSidewaysScroll(page);

  // Operations: the map pins of this run's city (3 searched, 1 not found, 1 error → red).
  await page.getByRole("link", { name: "Operations" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/reports\/ops$/);
  await expect(page.getByTestId("ops-total")).toBeVisible();
  await page.goto(`/en/admin/reports/ops?city=${CITY}`);
  await expect(page.getByTestId("ops-total")).toContainText("0");
  const week = page.getByTestId("ops-maps").locator('tr[data-row="maps"]');
  await expect(week).toHaveCount(1);
  await expect(week).toHaveAttribute("data-red", "1");
  await expect(week).toContainText("Over the limit");
  if (testInfo.project.name === "mobile") {
    await expectNoSidewaysScroll(page);
    await page.goto("/en/admin/reports/ops");
    await expectNoSidewaysScroll(page);
  }
});

test("a content editor reads the funnel but not operations", async ({ page }) => {
  await loginWithTestOtp(page, await staffMember("content_editor", [], "Report Editor"));
  await page.goto("/en/admin/reports");
  await expect(page).toHaveURL(/\/en\/admin\/reports\/funnel$/);
  await expect(page.getByRole("link", { name: "Operations" })).toHaveCount(0);
  await page.goto("/en/admin/reports/ops");
  await expect(page).toHaveURL(/\/en\/admin\/reports\/funnel$/);
});
