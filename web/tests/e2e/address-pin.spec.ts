import { expect, test, type Page } from "@playwright/test";
import { completeProfile, customerWithAddress, field, loginWithTestOtp, pinWithGps, queryDb, unusedTestNumber } from "./helpers";

/*
 * P4-T04 (05 §4 mitigation 8, 06 §2): the customer's address needs a map pin. An address saved
 * before maps gets one at booking step 2 ("Set exact location on map" → edit → back). With no map
 * (no browser key in CI, or Ola refusing it) the address is saved without one, marked "location
 * not confirmed", and booked with the `location_unconfirmed` flag; with the map a pin is required.
 */

/** cacheComponents keeps a visited page mounted but hidden: only look at the one on screen. */
const shown = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const continueButton = (page: Page) => page.getByRole("button", { name: "Continue" }).filter({ visible: true });
const openSlot = (page: Page) => page.locator('label:has(input[name="timeSlot"]:not([disabled]))').filter({ visible: true }).first();

async function flagsOf(id: string): Promise<string[]> {
  const [b] = await queryDb<{ flags: string | string[] }>("SELECT flags FROM bookings WHERE id = ?", [id]);
  return typeof b!.flags === "string" ? JSON.parse(b!.flags) : b!.flags;
}

async function toAddressStep(page: Page) {
  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await continueButton(page).click();
  await expect(page).toHaveURL(/\/en\/app\/book\/ac-repair\/address$/);
}

async function confirmBooking(page: Page): Promise<string> {
  await continueButton(page).click();
  await expect(page).toHaveURL(/\/slot$/);
  await openSlot(page).click();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  return page.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
}

test("an address saved before maps: step 2 asks for a pin, the edit screen sets it and comes back", async ({ page }) => {
  test.slow();
  const phone = await customerWithAddress(page);
  // As migration 0047 left the old addresses: no pin, not marked "no map".
  await queryDb("UPDATE addresses SET lat = NULL, lng = NULL, location_unconfirmed = 0 WHERE user_id = (SELECT id FROM profiles WHERE phone = ?)", [`+91${phone}`]);

  await page.goto("/en/app/addresses");
  await expect(shown(page, "address-card")).toContainText("Exact location not set — tap Edit to place the pin.");

  await toAddressStep(page);
  await expect(shown(page, "pin-missing")).toHaveText("Exact location not set");
  await continueButton(page).click();
  await expect(page.getByText("Set the exact location of this address on the map first.")).toBeVisible();
  await expect(page).toHaveURL(/\/address$/);

  await shown(page, "set-pin").click();
  await expect(page).toHaveURL(/\/en\/app\/addresses\/[0-9a-f-]{36}\/edit\?next=/);
  await pinWithGps(page);
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/en\/app\/book\/ac-repair\/address$/);
  await expect(shown(page, "pin-missing")).toHaveCount(0);
  await expect(shown(page, "set-pin")).toHaveCount(0);

  const id = await confirmBooking(page);
  expect(await flagsOf(id)).toEqual([]);
});

test("no pin: with the map it is required; without it the address is 'not confirmed' and the booking flagged", async ({ page }) => {
  test.slow();
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Ravi Kumar");
  await expect(page).toHaveURL(/\/en\/app$/);

  await page.goto("/en/app/addresses/new");
  await field(page, "House / flat no., building, street").fill("Ward 12, Near Durga Mandir");
  await field(page, "Area / locality").fill("Vishnupur");
  await field(page, "PIN code").fill("851101");
  // The map comes up (centre pin) or says it isn't available.
  await expect(shown(page, "centre-pin").or(shown(page, "map-unavailable"))).toBeVisible({ timeout: 20_000 });
  const picker = shown(page, "location-picker");

  if ((await shown(page, "centre-pin").count()) > 0) {
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(page.getByText("Set your exact location: use your location, search, or move the map.")).toBeVisible();
    await expect(picker).toHaveAttribute("data-invalid");
    await pinWithGps(page);
    await expect(picker).not.toHaveAttribute("data-invalid");
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(page).toHaveURL(/\/en\/app\/addresses$/);
    await expect(shown(page, "pin-missing")).toHaveCount(0);
    return;
  }

  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/en\/app\/addresses$/);
  await expect(shown(page, "address-card")).toContainText("Exact location not set");
  const [row] = await queryDb<{ location_unconfirmed: number }>(
    "SELECT a.location_unconfirmed FROM addresses a JOIN profiles p ON p.id = a.user_id WHERE p.phone = ?",
    [`+91${phone}`],
  );
  expect(row!.location_unconfirmed).toBe(1);

  // Bookable: staff confirm the location by phone.
  await toAddressStep(page);
  await expect(shown(page, "pin-missing")).toHaveText("No exact location — we'll call you to confirm it.");
  const id = await confirmBooking(page);
  expect(await flagsOf(id)).toEqual(["location_unconfirmed"]);
});
