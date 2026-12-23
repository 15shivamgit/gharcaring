import { expect, test } from "@playwright/test";
import { customerWithAddress, queryDb } from "./helpers";

/*
 * P9-T02 (06 §17.2, 08): a customer finds "Refer a friend" on their profile and shares their code;
 * a new customer types it on their first booking and gets the discount.
 */

let before: { value: string }[] = [];

test.beforeAll(async () => {
  before = await queryDb<{ value: string }>("SELECT CAST(value AS CHAR) AS value FROM app_settings WHERE `key` = 'referral_enabled'");
  await queryDb("INSERT INTO app_settings (`key`, value) VALUES ('referral_enabled', 'true') ON DUPLICATE KEY UPDATE value = 'true'");
});

test.afterAll(async () => {
  if (before[0]) await queryDb("UPDATE app_settings SET value = ? WHERE `key` = 'referral_enabled'", [before[0].value]);
  else await queryDb("DELETE FROM app_settings WHERE `key` = 'referral_enabled'");
});

test("a friend's code gives a new customer the discount", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once: it switches a site-wide setting");
  test.slow();
  await customerWithAddress(page);
  await page.goto("/en/app/profile");
  await page.getByRole("link", { name: "Refer a friend" }).click();
  await expect(page).toHaveURL(/\/en\/app\/refer$/);
  const code = (await page.getByTestId("referral-code").filter({ visible: true }).textContent())!.trim();
  expect(code).toMatch(/^REF[A-HJ-NP-Z2-9]{6}$/);
  await expect(page.getByTestId("referral-share")).toHaveAttribute("href", new RegExp(`^https://wa\\.me/\\?text=.*${code}`));
  await expect(page.getByTestId("rewards-empty")).toBeVisible();

  const context = await browser.newContext({ viewport: page.viewportSize() ?? undefined });
  try {
    const friend = await context.newPage();
    await customerWithAddress(friend);
    await friend.goto("/en/app/book/ac-repair");
    await friend.getByRole("button", { name: "Not cooling", exact: true }).click();
    await friend.getByRole("button", { name: "Continue" }).click();
    await expect(friend).toHaveURL(/\/address$/);
    await friend.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
    await expect(friend).toHaveURL(/\/slot$/);
    await friend.locator('label:has(input[name="timeSlot"]:not([disabled]))').first().click();
    await friend.getByRole("button", { name: "Have a coupon or referral code?" }).click();
    await friend.getByLabel("Coupon or referral code").fill(code.toLowerCase());
    await friend.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(friend.getByTestId("coupon-applied")).toContainText(`${code} applied — ₹50 off the visit fee`);
    await friend.getByRole("button", { name: "Confirm booking" }).filter({ visible: true }).click();
    await expect(friend).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
    await expect(friend.getByTestId("discount-line")).toContainText(`Discount (${code})`);
    const id = friend.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
    const [row] = await queryDb<{ status: string }>("SELECT status FROM referrals WHERE booking_id = ?", [id]);
    expect(row?.status).toBe("pending");
  } finally {
    await context.close();
  }
});
