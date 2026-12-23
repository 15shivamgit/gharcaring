import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { customerWithAddress, loginWithTestOtp, queryDb, staffMember } from "./helpers";

/*
 * P9-T01 (06 §17.1, 08 §1.3): a customer applies a coupon on the wizard's last step and the booking
 * shows the discount; an ops manager adds a coupon in Admin → Coupons.
 */

const TAG = randomUUID().replace(/-/g, "").slice(-6).toUpperCase();
const codes: string[] = [];

test.afterAll(async () => {
  for (const code of codes) {
    // Bookings keep the coupon's snapshot; unlink them so the coupon row can go.
    await queryDb("UPDATE bookings b JOIN coupons c ON c.id = b.coupon_id SET b.coupon_id = NULL WHERE c.code = ?", [code]);
    await queryDb("DELETE FROM coupons WHERE code = ?", [code]);
  }
});

test("a customer applies a coupon and the booking shows the discount", async ({ page }, testInfo) => {
  test.slow();
  const code = `E2E${TAG}${testInfo.project.name === "mobile" ? "M" : "D"}`;
  codes.push(code);
  await queryDb("INSERT INTO coupons (id, code, kind, value, category_ids) VALUES (UUID(), ?, 'flat', 5000, JSON_ARRAY())", [code]);
  await customerWithAddress(page);

  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/slot$/);
  await page.locator('label:has(input[name="timeSlot"]:not([disabled]))').first().click();

  await page.getByRole("button", { name: "Have a coupon or referral code?" }).click();
  const box = page.getByLabel("Coupon or referral code");
  await box.fill("nosuch1");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("This code doesn't work. Check it and try again.")).toBeVisible();
  await box.fill(code.toLowerCase());
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByTestId("coupon-applied")).toContainText(`${code} applied — ₹50 off the visit fee`);
  await expect(page.getByTestId("summary-discount").filter({ visible: true })).toContainText("−₹50");
  await expect(page.getByTestId("summary-to-pay").filter({ visible: true })).toContainText("₹149");

  await page.getByRole("button", { name: "Confirm booking" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  await expect(page.getByTestId("discount-line")).toContainText(`Discount (${code})`);
  await expect(page.getByTestId("discount-line")).toContainText("−₹50");
  const id = page.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
  const [row] = await queryDb<{ discount_paise: number; total_due_paise: number }>("SELECT discount_paise, total_due_paise FROM bookings WHERE id = ?", [id]);
  expect(row).toMatchObject({ discount_paise: 5000, total_due_paise: 14900 });
});

test("an ops manager adds a coupon", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.slow();
  const code = `NEW${TAG}`;
  codes.push(code);
  await loginWithTestOtp(page, await staffMember("ops_manager", ["Begusarai"], "Coupon Manager"));
  await page.goto("/en/admin/coupons");
  await page.getByRole("link", { name: "Add coupon" }).click();
  await expect(page).toHaveURL(/\/admin\/coupons\/new$/);

  // The label also holds the hint, so its name starts with "Code".
  await page.getByRole("textbox", { name: /^Code/ }).fill(code.toLowerCase());
  await page.getByLabel("% off").check();
  await page.getByLabel("Percent off").fill("10");
  await page.getByLabel("Most it takes off (₹)").fill("150");
  await page.getByLabel("Total uses").fill("100");
  await page.getByRole("button", { name: "Create coupon" }).click();

  await expect(page).toHaveURL(/\/admin\/coupons\/[0-9a-f-]{36}\?saved=1$/);
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.getByRole("link", { name: "All coupons" }).click();
  const row = page.getByTestId("admin-coupons").filter({ visible: true }).getByRole("row").filter({ hasText: code });
  await expect(row).toContainText("10% off, up to ₹150");
  await expect(row).toContainText("0 / 100");
  await expect(row).toContainText("Active");
});
