import { expect, test } from "@playwright/test";
import { bookAc, customerWithAddress, expectStaticMap, mapsConfigured, queryDb } from "./helpers";

/*
 * P4-T09 (05 §4, 08 booking detail): the customer sees their pin on a small map before the visit.
 * The e2e address is pinned (P4-T04); the test first removes the booking's pin, then sets it. With the server key (local) the
 * picture loads; without it (CI) no map is drawn — only the written address.
 */

const PIN = { latitude: 25.4182, longitude: 86.1272 };

test("the booking detail shows the pin on a static map until the booking is finished", async ({ page }) => {
  test.slow();
  await customerWithAddress(page);
  const id = await bookAc(page);
  // No pin (staff booked it, or the map wasn't available — P4-T04): just the address.
  await queryDb("UPDATE bookings SET lat = NULL, lng = NULL WHERE id = ?", [id]);
  await page.reload();
  await expect(page.getByTestId("booking-status")).toHaveText("Pending");
  await expect(page.getByTestId("static-map")).toHaveCount(0);

  await queryDb("UPDATE bookings SET lat = ?, lng = ? WHERE id = ?", [PIN.latitude, PIN.longitude, id]);
  await page.reload();
  await expect(page.getByTestId("booking-status")).toHaveText("Pending");
  await expectStaticMap(page, await mapsConfigured(page), PIN);

  // Dark mode asks for the dark picture.
  if (await mapsConfigured(page)) {
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect(page.getByTestId("static-map").getByRole("img")).toHaveAttribute("src", /mode=dark$/);
  }

  // A finished booking: no map.
  await queryDb("UPDATE bookings SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
  await page.reload();
  await expect(page.getByTestId("booking-status")).toHaveText("Cancelled");
  await expect(page.getByTestId("static-map")).toHaveCount(0);
});
