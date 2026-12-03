import { expect, type Page } from "@playwright/test";

/** OTP accepted by the e2e server for +9199999XXXXX numbers (playwright.config.ts). */
export const TEST_OTP = "123456";

/** Random 10-digit number in the e2e-only range 99999XXXXX, avoiding the demo users (999990000x). */
export function randomTestNumber(): string {
  return `99999${String(100 + Math.floor(Math.random() * 99_900)).padStart(5, "0")}`;
}

/** Logs in through the real UI; stops right after the OTP is accepted. */
export async function loginWithTestOtp(page: Page, tenDigits: string, next?: string) {
  await page.goto(`/en/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(tenDigits);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await expect(page).toHaveURL(/\/en\/login\/verify/);
  await page.getByLabel("6-digit OTP").fill(TEST_OTP);
  await expect(page).not.toHaveURL(/\/en\/login\/(verify|continue)/);
}

/** Fills the profile step (name + consent). */
export async function completeProfile(page: Page, name = "Test User") {
  await page.getByLabel("Full name").fill(name);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Continue" }).click();
}

/**
 * Visible form field by its exact label. Next keeps recently visited pages mounted but hidden
 * (back/forward state), so an earlier form with the same label can still be in the DOM.
 */
export function field(page: Page, label: string) {
  return page.getByLabel(label, { exact: true }).filter({ visible: true });
}
