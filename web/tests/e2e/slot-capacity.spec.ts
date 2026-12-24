import { expect, test } from "@playwright/test";
import { bookingsOf, customerWithAddress, queryDb } from "./helpers";

/*
 * P9-T04 (06 §3.2): with "Limit bookings to free technicians" on, a city with no technician for
 * the service shows every slot Full in wizard step 3 and nothing can be booked; off, the slots
 * open again. (Counting and the service checks are in tests/db/740-slot-capacity.)
 */

test.skip(({ isMobile }) => isMobile, "one screen size is enough for the rule");

const KEY = "slot_capacity_enabled";

test("a city with no technician shows Full slots while the limit is on", async ({ page }) => {
  test.slow();
  const [saved] = await queryDb<{ value: string }>("SELECT CAST(value AS CHAR) AS value FROM app_settings WHERE `key` = ?", [KEY]);
  try {
    const phone = await customerWithAddress(page);
    const city = `E2E Nowhere ${Date.now() % 100000}`;
    await queryDb("UPDATE addresses a JOIN profiles p ON p.id = a.user_id SET a.city = ? WHERE p.phone = ?", [city, `+91${phone}`]);
    await queryDb("INSERT INTO app_settings (`key`, value) VALUES (?, CAST('true' AS JSON)) ON DUPLICATE KEY UPDATE value = CAST('true' AS JSON)", [KEY]);

    await page.goto("/en/app/book/ac-repair");
    await page.getByRole("button", { name: "Not cooling", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/address$/);
    await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/slot$/);

    // Tomorrow: every slot is Full and can't be picked.
    await page.getByRole("button", { name: "Tomorrow" }).click();
    const slots = page.locator('input[name="timeSlot"]');
    await expect(slots.first()).toBeDisabled();
    expect(await page.locator('input[name="timeSlot"]:not([disabled])').count()).toBe(0);
    await expect(page.getByTestId("slot-full").first()).toHaveText("Full");
    await expect(page.getByText("This day is full. Pick another day.")).toBeVisible();
    await page.getByRole("button", { name: "Confirm booking" }).click();
    expect(await bookingsOf(phone)).toHaveLength(0);

    // Off again: the slots open.
    await queryDb("UPDATE app_settings SET value = CAST('false' AS JSON) WHERE `key` = ?", [KEY]);
    await page.reload();
    await page.getByRole("button", { name: "Tomorrow" }).click();
    await expect(page.locator('input[name="timeSlot"]:not([disabled])').first()).toBeAttached();
    await expect(page.getByTestId("slot-full")).toHaveCount(0);
  } finally {
    if (saved) await queryDb("UPDATE app_settings SET value = CAST(? AS JSON) WHERE `key` = ?", [saved.value, KEY]);
    else await queryDb("DELETE FROM app_settings WHERE `key` = ?", [KEY]);
  }
});
