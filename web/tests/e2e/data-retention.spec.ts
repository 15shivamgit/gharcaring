import { expect, test } from "@playwright/test";
import { bookAc, customerWithAddress, loginWithTestOtp, photo, queryDb, staffMember } from "./helpers";

/*
 * P8-T19 (03 §7, guides/05 §6): 90 days after the job the cron data-retention deletes the booking's
 * photo — it is gone from the customer's page, its link answers 404, and the staff page says why. The
 * time limits of every kind of data are covered in tests/db/820.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts

test("a booking's photo is deleted 90 days after the job, and staff see why it is gone", async ({ page, browser, request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one run is enough");
  test.slow();
  await customerWithAddress(page);
  const id = await bookAc(page, await photo(page, "ac.png"));
  const shown = page.getByTestId("booking-photo");
  await expect(shown).toHaveCount(1);
  const link = (await shown.getAttribute("src"))!;
  expect((await page.request.get(link)).status()).toBe(200);

  await queryDb("UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3) - INTERVAL 91 DAY, payment_status = 'paid', updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
  expect((await request.get("/api/cron/data-retention")).status()).toBe(401);
  const run = await request.get("/api/cron/data-retention", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(run.status()).toBe(200);
  const gone = (await run.json()) as Record<string, number>;
  expect(Object.keys(gone)).toEqual(["bookingPhotos", "statistics", "distances", "staffActions", "sessions", "counters"]);
  expect(gone.bookingPhotos).toBeGreaterThanOrEqual(1);

  await page.goto(`/en/app/bookings/${id}`);
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("booking-photo")).toHaveCount(0);
  expect((await page.request.get(link)).status()).toBe(404);

  const agent = await staffMember("ops_agent", [], "Asha Singh");
  const staff = await browser.newContext();
  try {
    const s = await staff.newPage();
    await loginWithTestOtp(s, agent, `/en/admin/bookings/${id}`);
    await expect(s.getByTestId("photos-deleted")).toHaveText("Photos deleted. We keep them for 90 days after a booking ends.");
    await expect(s.getByTestId("admin-timeline")).toContainText("Photos added");
  } finally {
    await staff.close();
  }
});
