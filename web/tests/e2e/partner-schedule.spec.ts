import { expect, test } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb } from "./helpers";

/*
 * P9-T03 (06 §3.1, FR-M-16): a technician sets their working hours in Profile; staff see them on
 * the partner page. (Dispatch and the assign rules are in tests/db/730-mechanic-schedule.)
 */

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

const DEMO_ADMIN = "9999900001";

test("Profile → Working hours: turn off Sunday and Monday 3–6 PM, save, and staff see it", async ({ page, browser }) => {
  test.slow();
  const id = await approvedPartner(page, "Sohan Paswan");

  await page.goto("/en/partner/profile");
  const link = page.getByTestId("schedule-link");
  await expect(link).toContainText("Every day, all slots");
  await link.click();
  await expect(page).toHaveURL(/\/en\/partner\/profile\/schedule$/);
  await expect(page.getByRole("heading", { level: 1, name: "Working hours" }).filter({ visible: true })).toBeVisible();

  const sunday = page.getByTestId("schedule-day-0");
  const monday = page.getByTestId("schedule-day-1");
  await sunday.getByRole("button", { name: "Day off" }).click();
  await expect(sunday).toContainText("Off all day");
  await monday.getByRole("button", { name: "3 – 6 PM" }).click();
  await expect(monday.getByRole("button", { name: "3 – 6 PM" })).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("schedule-save").click();
  await expect(page.getByText("Working hours saved.")).toBeVisible();

  const rows = await queryDb<{ k: string }>("SELECT CONCAT(weekday, ':', time_slot) AS k FROM mechanic_weekly_off WHERE mechanic_id = ?", [id]);
  const keys = rows.map((r) => r.k);
  expect(keys).toEqual(expect.arrayContaining(["0:09_12", "0:12_15", "0:15_18", "1:15_18"]));
  expect(keys.filter((k) => k.startsWith("1:"))).toEqual(["1:15_18"]);

  // Every slot off is refused: go Offline instead.
  for (const day of [1, 2, 3, 4, 5, 6]) await page.getByTestId(`schedule-day-${day}`).getByRole("button", { name: "Day off" }).click();
  await page.getByTestId("schedule-save").click();
  await expect(page.getByText("Keep at least one slot on. To stop work for a while, go Offline.")).toBeVisible();

  // Saved state survives a reload; Profile counts the slots off.
  await page.reload();
  await expect(page.getByTestId("schedule-day-0")).toContainText("Off all day");
  await expect(page.getByTestId("schedule-day-1").getByRole("button", { name: "3 – 6 PM" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("schedule-day-2")).not.toContainText("Off all day");
  await page.goto("/en/partner/profile");
  await expect(page.getByTestId("schedule-link")).toContainText(/\d+ slots off each week/);

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await loginWithTestOtp(admin, DEMO_ADMIN);
  await admin.goto(`/en/admin/partners/${id}`);
  const hours = admin.getByTestId("working-hours");
  await expect(hours).toContainText("Monday: 3 – 6 PM");
  await expect(hours).toContainText("Sunday: Off all day");
  await adminContext.close();
});
