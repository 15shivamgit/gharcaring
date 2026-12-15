import { expect, test } from "@playwright/test";
import { PRIVACY_CONSENT, completeProfile, loginWithTestOtp, pickPartnerLanguage, randomTestNumber } from "./helpers";

// Needs MySQL (`pnpm db:up`). P1-T04: role → name + consent → home; surfaces are gated.

test.describe("onboarding (P1-T04)", () => {
  test("new customer: role → profile (consent required) → /app; returning user skips steps", async ({
    page,
    context,
  }) => {
    const phone = randomTestNumber();
    await loginWithTestOtp(page, phone);
    await expect(page).toHaveURL(/\/en\/login\/role$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("How will you use GharCare?");

    // Without a role the customer app is closed: the gate sends the user back to the role step.
    await page.goto("/en/app");
    await expect(page).toHaveURL(/\/en\/login\/role$/);

    await page.getByRole("button", { name: /I need a service/ }).click();
    await expect(page).toHaveURL(/\/en\/login\/profile$/);

    // Role chosen, but no name/consent yet: still gated.
    await page.goto("/en/app/bookings");
    await expect(page).toHaveURL(/\/en\/login\/profile$/);

    await page.getByLabel("Full name").fill("Ravi Kumar");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText("tick the box");
    // The typed name survives the error (React resets forms after an action).
    await expect(page.getByLabel("Full name")).toHaveValue("Ravi Kumar");

    await page.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/en\/app$/);

    // The role page can't be reused to change the role.
    await page.goto("/en/login/role");
    await expect(page).toHaveURL(/\/en\/app$/);

    // Returning user: log in again with the same number → straight home.
    await context.clearCookies();
    await loginWithTestOtp(page, phone);
    await expect(page).toHaveURL(/\/en\/app$/);
  });

  test("from a service page: role is set to customer automatically and next is kept", async ({ page }) => {
    await loginWithTestOtp(page, randomTestNumber(), "/en/services/ac-repair");
    await expect(page).toHaveURL(/\/en\/login\/profile\?next=%2Fen%2Fservices%2Fac-repair$/);
    await completeProfile(page, "Sita Devi");
    await expect(page).toHaveURL(/\/en\/services\/ac-repair$/);
  });

  test("technician: ends in the partner app and can't open the customer app", async ({ page }) => {
    await loginWithTestOtp(page, randomTestNumber());
    await page.getByRole("button", { name: /I'm a technician/ }).click();
    await completeProfile(page, "Mohan Mistri");
    await pickPartnerLanguage(page);
    // A new technician's application is a draft, so the partner app opens registration (P3-T04).
    await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);

    await page.goto("/en/app");
    await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
    await page.goto("/en/admin");
    await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
  });

  test("logged-out visits to onboarding steps go to login", async ({ page }) => {
    await page.goto("/en/login/role");
    await expect(page).toHaveURL(/\/en\/login$/);
    await page.goto("/en/login/profile");
    await expect(page).toHaveURL(/\/en\/login$/);
  });
});
