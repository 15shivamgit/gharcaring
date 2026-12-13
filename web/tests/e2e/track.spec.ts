import { expect, test } from "@playwright/test";
import { queryDb, seedBooking } from "./helpers";

/*
 * P6-T11 (FR-C-27): the public "Track booking" page, logged out. The SMS link fills in the
 * booking ID; a wrong phone number gets one generic message; the right one shows the status, the
 * visit and "finding a technician", and nothing private. The rate limit itself is covered by
 * tests/db/350-public-tracking.test.ts.
 */

test("track a booking without logging in: the ID from the link, a wrong phone, the right one", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "a customer's phone; run once");
  test.slow(); // the booking is made by a fresh customer first
  // Every e2e browser comes from the same IP: start with no wrong tries counted.
  await queryDb("DELETE FROM rate_limit WHERE `key` LIKE 'track:%'");
  const { id, phone } = await seedBooking(browser);
  const [booking] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  const code = booking!.code;

  // Footer → Track booking.
  await page.goto("/en/faq");
  await page.getByRole("contentinfo").getByRole("link", { name: "Track booking" }).click();
  await expect(page).toHaveURL(/\/en\/track$/);
  await expect(page.getByRole("heading", { name: "Track your booking", level: 1 })).toBeVisible();

  // The SMS link: /track?code=… (no locale) → the ID is filled in.
  await page.goto(`/track?code=${code}`);
  await expect(page).toHaveURL(new RegExp(`/en/track\\?code=${code}$`));
  await expect(page.getByLabel("Booking ID")).toHaveValue(code);

  // A wrong phone number: one generic message.
  await page.getByLabel("Phone number").fill("9000000001");
  await page.getByRole("button", { name: "Track booking" }).click();
  await expect(page.getByText("We couldn't find a booking with this ID and phone number. Check both and try again.")).toBeVisible();
  await expect(page.getByTestId("track-result")).toHaveCount(0);

  // The right one: status, visit, no technician yet — and the phone number is not in the URL.
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Track booking" }).click();
  const result = page.getByTestId("track-result");
  await expect(result).toContainText(`Booking ID: ${code}`);
  await expect(page.getByTestId("track-status")).toHaveText("Pending");
  await expect(page.getByTestId("track-technician")).toHaveText("Finding the best technician…");
  await expect(result).not.toContainText("Ward 12");
  expect(page.url()).not.toContain(phone);
  await expect(result.getByRole("link", { name: "Log in with this number for the start code and full details" })).toHaveAttribute("href", "/en/login");

  // Hindi.
  await page.goto(`/hi/track?code=${code}`);
  // The ID from the link shows once the form has hydrated; typing before that is lost.
  await expect(page.getByLabel("बुकिंग ID")).toHaveValue(code);
  await page.getByLabel("फ़ोन नंबर").fill(phone);
  await page.getByRole("button", { name: "बुकिंग ट्रैक करें" }).click();
  await expect(page.getByTestId("track-result")).toContainText(`बुकिंग ID: ${code}`);
  await queryDb("DELETE FROM rate_limit WHERE `key` LIKE 'track:%'");
});
