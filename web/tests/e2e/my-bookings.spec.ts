import { expect, test, type Page } from "@playwright/test";
import { bookingsOf, customerWithAddress, queryDb } from "./helpers";

/*
 * P2-T07: My bookings (tabs, empty states) and the booking detail — timeline, reschedule and
 * cancel following the rules (free before the technician sets off, late fee after).
 */

const openSlot = (page: Page) => page.locator('label:has(input[name="timeSlot"]:not([disabled]))').first();

/** Books AC Repair through the wizard; returns the booking id from the detail URL. */
async function bookAc(page: Page): Promise<string> {
  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await expect(page.getByRole("radio", { name: /Ward 12/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/slot$/);
  await openSlot(page).click();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  return page.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
}

test("bookings list, timeline, reschedule and free cancel", async ({ page }) => {
  test.slow();
  const phone = await customerWithAddress(page);

  // Empty states on both tabs.
  await page.goto("/en/app/bookings");
  await expect(page.getByRole("heading", { name: "No active bookings" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Book a service" })).toBeVisible();
  await page.getByRole("link", { name: "Past", exact: true }).click();
  await expect(page).toHaveURL(/\?tab=past$/);
  await expect(page.getByRole("heading", { name: "No past bookings yet" })).toBeVisible();

  const id = await bookAc(page);
  const [booking] = await bookingsOf(phone);

  // Detail: finding a technician, timeline starts at Booked, no start code yet.
  await expect(page.getByTestId("mechanic-finding")).toBeVisible();
  const timeline = page.getByTestId("booking-timeline");
  await expect(timeline.locator('li[aria-current="step"]')).toContainText("Booked");
  await expect(timeline.locator('li[data-state="upcoming"]').first()).toContainText("Technician assigned");
  await expect(page.getByTestId("start-otp")).toHaveCount(0);

  // Active tab lists it; the card opens the detail.
  await page.goto("/en/app/bookings");
  const card = page.getByTestId("booking-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(booking!.code);
  await expect(card).toContainText("Pending");
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/bookings/${id}$`));

  // Reschedule to the last day shown (all its slots are open).
  await page.getByRole("button", { name: "Reschedule" }).click();
  const sheet = page.getByRole("dialog", { name: "Change date & time" });
  await expect(sheet).toBeVisible();
  const lastDay = sheet.locator("button[aria-pressed]").last();
  const dayLabel = (await lastDay.textContent())!.trim();
  await lastDay.click();
  const slot = sheet.locator('label:has(input[name="rescheduleSlot"]:not([disabled]))').first();
  const slotLabel = (await slot.textContent())!.trim();
  await slot.click();
  await sheet.getByRole("button", { name: "Save new time" }).click();
  await expect(page.getByRole("status").filter({ hasText: "New time saved." })).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId("booking-when")).toHaveText(`${dayLabel} · ${slotLabel}`);
  await expect(timeline).toContainText(`Moved to ${dayLabel} · ${slotLabel}`);

  // Cancel: free while nobody is on the way.
  await page.getByRole("button", { name: "Cancel booking" }).click();
  const confirm = page.getByRole("dialog", { name: "Cancel this booking?" });
  await expect(confirm).toContainText("Cancelling is free right now.");
  await confirm.getByRole("radio", { name: "Changed my plans" }).check();
  await confirm.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your booking is cancelled." })).toBeVisible();
  await expect(page.getByTestId("booking-status")).toHaveText("Cancelled");
  await expect(timeline.locator("li").last()).toContainText("Cancelled");
  await expect(timeline.locator('li[data-state="upcoming"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel booking" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reschedule" })).toHaveCount(0);

  const [after] = await bookingsOf(phone);
  expect(after).toMatchObject({ status: "cancelled", cancel_reason: "Changed my plans", cancellation_fee_paise: 0 });

  // It moved from Active to Past.
  await page.goto("/en/app/bookings");
  await expect(page.getByRole("heading", { name: "No active bookings" })).toBeVisible();
  await page.goto("/en/app/bookings?tab=past");
  await expect(page.getByTestId("booking-card")).toContainText("Cancelled");
});

test("once the technician is on the way: start code shown, no reschedule, cancel shows the fee", async ({ page }) => {
  test.slow();
  const phone = await customerWithAddress(page);
  const id = await bookAc(page);

  // Phase 3 moves bookings along; here the test does it directly.
  await queryDb("UPDATE bookings SET status = 'on_the_way' WHERE id = ?", [id]);
  await page.goto(`/en/app/bookings/${id}`);
  await expect(page.getByTestId("booking-status")).toHaveText("On the way");
  await expect(page.getByTestId("start-otp")).toHaveText(/^\d{4}$/);
  await expect(page.getByRole("button", { name: "Reschedule" })).toHaveCount(0);

  await page.getByRole("button", { name: "Cancel booking" }).click();
  const confirm = page.getByRole("dialog", { name: "Cancel this booking?" });
  await expect(confirm).toContainText("a cancellation fee of ₹49 applies");
  await confirm.getByRole("button", { name: "Cancel and pay ₹49" }).click();
  await expect(page.getByText("Cancellation fee due: ₹49")).toBeVisible();
  await expect(page.getByTestId("start-otp")).toHaveCount(0);

  const [after] = await bookingsOf(phone);
  expect(after).toMatchObject({ status: "cancelled", cancel_reason: null, cancellation_fee_paise: 4900 });
});

test("an unknown booking id is a 404, and Hindi labels render", async ({ page }) => {
  await customerWithAddress(page);
  await page.goto("/en/app/bookings/0190a0b0-0000-7000-8000-000000000000");
  await expect(page.getByRole("heading", { name: /Page not found/ })).toBeVisible();

  await page.goto("/hi/app/bookings");
  await expect(page.getByRole("link", { name: "चालू" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "कोई चालू बुकिंग नहीं" })).toBeVisible();
});
