import { expect, test } from "@playwright/test";
import mysql from "mysql2/promise";
import { completeProfile, loginWithTestOtp, unusedTestNumber } from "./helpers";

/*
 * P2-T04: the catalog comes from MySQL (seeded by `pnpm db:seed`), on the marketing pages and
 * the customer home, and a fee changed in the database shows up after the cache revalidates.
 */

test("service page shows common issues and the rate card from the database", async ({ page }) => {
  await page.goto("/en/services/ac-repair");
  await expect(page.getByRole("heading", { level: 1, name: "AC Repair" })).toBeVisible();
  await expect(page.getByText("Not cooling")).toBeVisible();
  const rates = page.getByRole("region", { name: "Common repairs & usual prices" });
  await expect(rates).toContainText("Gas refill (full)");
  await expect(rates).toContainText("₹1,800 – ₹3,000");
  await expect(rates).toContainText("Final price after inspection, only with your approval.");

  await page.goto("/hi/services/geyser-repair");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("गीज़र");
  await expect(page.getByText("सर्दी स्पेशल")).toBeVisible();
});

test("unknown service slug is a 404 page", async ({ page }) => {
  await page.goto("/en/services/tv-repair");
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("customer home: greeting, address chip, featured card, service grid and search", async ({ page }) => {
  await loginWithTestOtp(page, await unusedTestNumber());
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Meena Devi");
  await expect(page).toHaveURL(/\/en\/app$/);

  await expect(page.getByRole("heading", { level: 1, name: "Namaste, Meena!" })).toBeVisible();
  await expect(page.getByTestId("address-chip")).toHaveText("Add your address");

  const featured = page.getByRole("region", { name: "In season" });
  await expect(featured).toContainText("Winter special");
  await expect(featured).toContainText("Geyser Repair");

  const grid = page.getByTestId("service-grid");
  await expect(grid.getByRole("link")).toHaveCount(10); // scrap pickup is seeded off
  await expect(grid.getByRole("link", { name: /AC Repair/ })).toContainText("₹199");
  await expect(page.getByTestId("active-booking")).toHaveCount(0);
  await expect(page.getByText("10 services")).toBeVisible();

  // The search box hides the cards that don't match (08 §1.3), in either language.
  const search = page.getByRole("searchbox", { name: "Search services" });
  await search.fill("गीज़र");
  await expect(grid.getByRole("link", { name: /Geyser Repair/ })).toBeVisible();
  await expect(grid.getByRole("link", { name: /AC Repair/ })).toBeHidden();
  await search.fill("zzzz");
  await expect(grid.getByRole("link").filter({ visible: true })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "No service matches “zzzz”." })).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(grid.getByRole("link").filter({ visible: true })).toHaveCount(10);
});

test("a fee changed in the database shows on /app after revalidation", async ({ page }, testInfo) => {
  // Needs a build with a short catalog cache (CI e2e job: CATALOG_REVALIDATE_SECONDS=5).
  test.skip(!process.env.CATALOG_REVALIDATE_SECONDS, "build without a short catalog cache");
  test.skip(testInfo.project.name !== "desktop", "changes shared data; run once");
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");

  const db = await mysql.createConnection(process.env.DATABASE_URL!);
  const [rows] = await db.query("SELECT inspection_fee_paise AS fee FROM service_categories WHERE slug = 'induction-repair'");
  const original = Number((rows as { fee: number }[])[0]!.fee);
  const target = original + 200; // ₹2 more, whatever the current fee is
  const setFee = (paise: number) =>
    db.execute("UPDATE service_categories SET inspection_fee_paise = ? WHERE slug = 'induction-repair'", [paise]);
  try {
    await loginWithTestOtp(page, await unusedTestNumber());
    await page.getByRole("button", { name: /I need a service/ }).click();
    await completeProfile(page);
    await expect(page).toHaveURL(/\/en\/app$/);
    const tile = page.getByTestId("service-grid").getByRole("link", { name: /Induction Repair/ });
    await expect(tile).toBeVisible();

    await setFee(target);
    // Stale-while-revalidate: the first request after expiry refreshes in the background.
    await expect(async () => {
      await page.reload();
      await expect(tile).toContainText(`₹${(target / 100).toLocaleString("en-IN")}`, { timeout: 1_000 });
    }).toPass({ timeout: 60_000, intervals: [2_000] });
  } finally {
    await setFee(original);
    await db.end();
  }
});
