import { expect, test } from "@playwright/test";

test("root redirects to English by default", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Repairs made easy");
});

test("language toggle switches to Hindi and is remembered", async ({ page }) => {
  await page.goto("/en");
  await page.getByRole("link", { name: "हिंदी" }).first().click();
  await expect(page).toHaveURL(/\/hi$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("रिपेयर अब आसान");

  // The cookie makes "/" open in Hindi next time.
  await page.goto("/");
  await expect(page).toHaveURL(/\/hi$/);
});

test("service page shows the inspection fee", async ({ page }) => {
  await page.goto("/en");
  await page.locator("#services").getByRole("link", { name: /AC Repair/ }).click();
  await expect(page).toHaveURL(/\/en\/services\/ac-repair$/);
  await expect(page.getByText("Inspection fee", { exact: true })).toBeVisible();
  await expect(page.getByText("₹199").first()).toBeVisible();
});

test("unknown pages return the localized 404", async ({ page }) => {
  const response = await page.goto("/en/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByText("Page not found")).toBeVisible();
});

test("developer tools (UI kit, GPS simulator) are not in production builds", async ({ page }) => {
  for (const path of ["/en/dev/ui", "/en/dev/gps-sim"]) {
    await page.goto(path);
    await expect(page.getByText("Page not found")).toBeVisible();
  }
});

test("customer and partner apps have their own manifests", async ({ page, request }) => {
  await page.goto("/en");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  // The partner layout links this route (signed-in only); check the manifest itself here.
  const res = await request.get("/en/partner/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  expect((await res.json()).name).toBe("GharCare Partner");
});

test("signed-in surfaces redirect logged-out users to login with ?next=", async ({ page }) => {
  for (const surface of ["app", "partner", "admin"]) {
    await page.goto(`/en/${surface}`);
    await expect(page).toHaveURL(new RegExp(`/en/login\\?next=%2Fen%2F${surface}$`));
  }
});

test("skip link is the first focusable element", async ({ page }) => {
  await page.goto("/en");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
});
