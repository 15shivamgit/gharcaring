import { expect, test } from "@playwright/test";

/*
 * P6-T12: the top loader with the real router. The router's requests for the next page (`_rsc`)
 * are held back, so the page change is slow: the bar shows, then goes once the new page is in.
 */

test("a slow page change shows the top bar until the new page is in; back leaves no bar", async ({ page }) => {
  await page.route(/[?&]_rsc=/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue().catch(() => undefined); // the page may have moved on
  });
  await page.goto("/en");
  const loader = page.getByTestId("top-loader");
  await expect(loader).toHaveCount(0);

  await page.locator("#services").getByRole("link", { name: /AC Repair/ }).click();
  await expect(loader).toBeVisible();
  await expect(page).toHaveURL(/\/en\/services\/ac-repair$/);
  await expect(page.getByText("Inspection fee", { exact: true })).toBeVisible();
  await expect(loader).toHaveCount(0);

  // Back to a page the router already has: quick, so no bar at all.
  await page.unroute(/[?&]_rsc=/);
  await page.goBack();
  await expect(page).toHaveURL(/\/en$/);
  await expect(loader).toHaveCount(0);
});
