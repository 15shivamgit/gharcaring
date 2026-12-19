import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, expectStaticMap, mapsConfigured, queryDb, seedBooking } from "./helpers";

/*
 * P3-T08: the partner job detail shows one action for the current step and walks a job from
 * Start journey to the start code (on a phone). The job is assigned in MySQL; the pin is set
 * there too (the e2e customer's address has none).
 */

const PIN = { latitude: 25.4182, longitude: 86.1272 };
const FAR = { latitude: 25.4362, longitude: 86.1272 }; // ~2 km north
const IST_NOW = "CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')";
/** A date whose 9 AM slot is already open for Start journey (from 7 AM IST), whatever the hour. */
const OPEN_DAY = `DATE(${IST_NOW} - INTERVAL 7 HOUR)`;

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

async function assignedJob(page: Page, browser: Parameters<typeof seedBooking>[0], day = OPEN_DAY) {
  const mechanicId = await approvedPartner(page);
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    `UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), scheduled_date = ${day}, time_slot = '09_12', lat = ?, lng = ? WHERE id = ?`,
    [mechanicId, PIN.latitude, PIN.longitude, id],
  );
  return { id, phone };
}

const status = (page: Page) => page.getByTestId("job-status");
const action = (page: Page) => page.getByTestId("job-action");

test("a partner goes from Start journey to the start code, one step at a time", async ({ page, context, browser }) => {
  test.slow();
  const { id, phone } = await assignedJob(page, browser);
  const otp = (await queryDb<{ otp: string }>("SELECT otp FROM booking_otps WHERE booking_id = ?", [id]))[0]!.otp;
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(PIN);

  // The jobs list opens the detail.
  await page.goto("/en/partner/jobs");
  await page.getByTestId("job-card").filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}$`));
  await expect(page.getByRole("heading", { level: 1, name: "AC Repair" })).toBeVisible();
  await expect(page.getByTestId("job-customer")).toHaveText("Ravi Kumar");
  await expect(page.getByTestId("call-customer")).toHaveAttribute("href", `tel:+91${phone}`);
  await expect(page.getByTestId("job-address-text")).toContainText("Ward 12, Near Durga Mandir, Vishnupur");
  // P4-T09: two-wheeler directions to the pin's coordinates, and the pin on a small map.
  await expect(page.getByTestId("navigate")).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=25.4182%2C86.1272&travelmode=two-wheeler");
  await expect(page.getByTestId("job-problem")).toHaveText("Not cooling");
  await expectStaticMap(page, await mapsConfigured(page), PIN);
  await page.evaluate(() => window.scrollTo(0, 0));

  // assigned → on the way
  await expect(action(page)).toHaveText("Start journey");
  await action(page).click();
  await expect(status(page)).toHaveText("On the way");
  await expect(action(page)).toHaveText("I've arrived");

  // Far from the pin: a warning first. "Not yet" changes nothing.
  await context.setGeolocation(FAR);
  await action(page).click();
  await expect(page.getByTestId("far-warning")).toContainText(/about 2(\.\d)? km/);
  await page.getByRole("button", { name: "Not yet" }).click();
  await expect(status(page)).toHaveText("On the way");

  // At the pin: arrives straight away.
  await context.setGeolocation(PIN);
  await action(page).click();
  await expect(status(page)).toHaveText("Arrived");
  await expect(action(page)).toHaveText("Enter start code");
  const [b] = await queryDb<{ flags: string | string[] }>("SELECT flags FROM bookings WHERE id = ?", [id]);
  expect(typeof b!.flags === "string" ? JSON.parse(b!.flags) : b!.flags).toEqual([]);

  // A wrong code is counted; the right one starts the inspection.
  await action(page).click();
  const digits = page.getByTestId("start-code-digit");
  await expect(digits.first()).toBeFocused();
  await expect(page.getByTestId("start-code-tries")).toHaveText("5 tries left");
  await page.keyboard.type(otp === "0000" ? "1111" : "0000");
  await page.getByRole("button", { name: "Start job" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("That code is wrong");
  await expect(page.getByTestId("start-code-tries")).toHaveText("4 tries left");
  await digits.first().fill(otp); // a pasted / auto-filled code spreads over the boxes
  await expect(digits.nth(3)).toHaveValue(otp[3]!);
  await page.getByRole("button", { name: "Start job" }).click();

  await expect(status(page)).toHaveText("Inspecting");
  await expect(page.getByTestId("job-action-bar")).toHaveCount(0);
  await expect(page.getByTestId("job-status-line")).toContainText("Check the appliance");
  await expect(page.getByTestId("booking-timeline")).toContainText("Journey started");
  await expect(page.getByTestId("booking-timeline")).toContainText("Inspection started");
  const [row] = await queryDb<{ status: string; started_at: Date | null }>("SELECT status, started_at FROM bookings WHERE id = ?", [id]);
  expect(row).toMatchObject({ status: "inspecting", started_at: expect.any(Date) });
});

test("Start journey waits for its time and for location; a locked code and an old job hide what they should", async ({ page, context, browser }) => {
  test.slow();
  const { id } = await assignedJob(page, browser, `DATE_ADD(DATE(${IST_NOW}), INTERVAL 3 DAY)`);

  // Too early: the button is there but off, with the opening time.
  await page.goto(`/en/partner/jobs/${id}`);
  await expect(page.getByTestId("job-action-bar")).toContainText(/You can start the journey on .+ at 7:00/);
  await expect(action(page)).toBeDisabled();

  // Open now, but location is blocked: the how-to sheet, then Try again once it's allowed.
  await queryDb(`UPDATE bookings SET scheduled_date = ${OPEN_DAY} WHERE id = ?`, [id]);
  await page.reload();
  await expect(action(page)).toBeEnabled();
  await action(page).click();
  await expect(page.getByTestId("location-help")).toBeVisible();
  await expect(status(page)).toHaveText("Assigned");
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(PIN);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(status(page)).toHaveText("On the way");

  // Five wrong codes earlier: no code entry, only support.
  await queryDb("UPDATE bookings SET status = 'arrived', updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
  await queryDb("UPDATE booking_otps SET attempts = 5 WHERE booking_id = ?", [id]);
  await page.reload();
  await expect(page.getByTestId("start-code-locked").filter({ visible: true })).toContainText("Too many wrong codes");
  await expect(action(page)).toHaveCount(0);

  // Finished more than a day ago (fee still unpaid): no number, no button.
  await queryDb("UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3) - INTERVAL 25 HOUR WHERE id = ?", [id]);
  await page.reload();
  await expect(page.getByTestId("call-customer")).toHaveCount(0);
  await expect(page.getByText("The customer's number is hidden once the job is over.")).toBeVisible();
  await expect(page.getByTestId("job-status-line")).toHaveText("Waiting for ₹199. The customer can pay online in their app, or collect cash / UPI.");

  // Hindi.
  await page.goto(`/hi/partner/jobs/${id}`);
  await expect(page.getByTestId("job-status-line")).toHaveText("₹199 बाकी है। ग्राहक अपने ऐप में ऑनलाइन भुगतान कर सकते हैं, या आप कैश / UPI ले लें।");
});

test("another partner's job is not found", async ({ page, browser }) => {
  test.slow(); // three logins (customer, partner, other partner): ~30 s on a busy machine
  const { id } = await assignedJob(page, browser);
  await page.context().clearCookies();
  await approvedPartner(page, "Other Partner");
  // (The page streams, so the HTTP status may already be 200; the not-found UI is what counts.)
  await page.goto(`/en/partner/jobs/${id}`);
  await expect(page.getByText("Page not found")).toBeVisible();
  await expect(page.getByTestId("job-action-bar")).toHaveCount(0);
});
