import { expect, test } from "@playwright/test";
import { PRIVACY_CONSENT, TEST_OTP, field as visibleField, pinWithGps, randomTestNumber } from "./helpers";

/*
 * P1-T09 (guides/06 §2, critical flow 1): a brand-new customer, start to finish, the way a real
 * person would click through it — home page → login → OTP → role → name + consent → app →
 * first saved address → logs in again later and lands straight in the app.
 * Runs in CI against a freshly migrated MySQL (.github/workflows/ci.yml, job `e2e`).
 */
test("first-time customer: login → role → profile → address, then a returning login", async ({ page, context }) => {
  const phone = randomTestNumber();
  const field = (label: string) => visibleField(page, label);

  // Home page → Login.
  await page.goto("/en");
  await page.getByRole("banner").getByRole("link", { name: "Login" }).click();
  await expect(page).toHaveURL(/\/en\/login$/);

  // Phone → OTP.
  await field("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await expect(page).toHaveURL(/\/en\/login\/verify/);
  await expect(page.getByText(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`)).toBeVisible();
  await field("6-digit OTP").fill(TEST_OTP);

  // New user: role.
  await expect(page).toHaveURL(/\/en\/login\/role$/);
  await page.getByRole("button", { name: /I need a service/ }).click();

  // Name + consent.
  await expect(page).toHaveURL(/\/en\/login\/profile$/);
  await field("Full name").fill("Sunita Kumari");
  await page.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  // Customer app home.
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // Profile tab → saved addresses → first address.
  await page.getByRole("navigation", { name: "App navigation" }).getByRole("link", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/en\/app\/profile$/);
  await expect(page.getByTestId("profile-card").getByRole("heading", { level: 2 })).toHaveText("Sunita Kumari");
  await page.getByRole("link", { name: "Saved addresses" }).click();
  await expect(page.getByRole("heading", { name: "Add your first address" })).toBeVisible();
  await page.getByRole("link", { name: "Add address" }).click();

  await pinWithGps(page);
  await field("House / flat no., building, street").fill("Ward 7, Near Primary School");
  await field("Area / locality").fill("Ulao");
  await field("Landmark (optional)").fill("Near Shiv Mandir");
  await field("PIN code").fill("851134");
  await page.getByRole("button", { name: "Save address" }).click();

  await expect(page).toHaveURL(/\/en\/app\/addresses$/);
  const home = page.getByRole("article", { name: "Home", exact: true });
  await expect(home).toContainText("Default");
  await expect(home).toContainText("Ward 7, Near Primary School");
  await expect(home).toContainText("Begusarai 851134");

  // Later, on a fresh browser: no onboarding again, the address is still there.
  await context.clearCookies();
  await page.goto("/en/login");
  await field("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await field("6-digit OTP").fill(TEST_OTP);
  await expect(page).toHaveURL(/\/en\/app$/);
  await page.goto("/en/app/addresses");
  await expect(page.getByRole("article", { name: "Home", exact: true })).toContainText("Ward 7, Near Primary School");
});
