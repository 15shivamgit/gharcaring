import { expect, test, type Page } from "@playwright/test";
import { bookAc, customerWithAddress, queryDb } from "./helpers";

/*
 * P2-T08: live status by polling. The admin "assign" screen comes later (P2-T09), so the test
 * plays the admin by writing the same change a service would: status + updated_at + event.
 */

async function adminSets(id: string, status: "assigned" | "cancelled") {
  await queryDb("UPDATE bookings SET status = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [status, id]);
  await queryDb(
    "INSERT INTO booking_events (booking_id, actor_type, from_status, to_status, event) VALUES (?, 'admin', 'pending', ?, ?)",
    [id, status, status],
  );
}

/** Counts GETs to this booking's status route from now on. */
function countPolls(page: Page, id: string) {
  const counter = { n: 0 };
  page.on("request", (r) => {
    if (r.url().endsWith(`/api/bookings/${id}/status`)) counter.n++;
  });
  return counter;
}

async function setVisibility(page: Page, state: "visible" | "hidden") {
  await page.evaluate((s) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

test("the detail page picks up an admin assignment within ~10 s, without a reload", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "timing test: run once");
  test.slow();
  await customerWithAddress(page);
  const id = await bookAc(page);
  await expect(page.getByTestId("booking-status")).toHaveText("Pending");
  await page.evaluate(() => ((window as unknown as { __sameDocument: boolean }).__sameDocument = true));

  await adminSets(id, "assigned");
  await expect(page.getByTestId("booking-status")).toHaveText("Assigned", { timeout: 15_000 });
  await expect(page.getByTestId("booking-timeline").locator('li[aria-current="step"]')).toContainText("Technician assigned");
  await expect(page.getByTestId("start-otp")).toHaveText(/^\d{4}$/);
  // Same document: the page updated in place, it was not reloaded.
  expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);
});

test("polling pauses in a hidden tab and stops once the booking is final", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "timing test: run once");
  test.slow();
  await customerWithAddress(page);
  const id = await bookAc(page);
  const polls = countPolls(page, id);

  await setVisibility(page, "hidden");
  const hiddenStart = polls.n;
  await page.waitForTimeout(12_000);
  expect(polls.n, "no polls while hidden").toBe(hiddenStart);

  await setVisibility(page, "visible");
  await expect.poll(() => polls.n, { timeout: 3_000 }).toBeGreaterThan(hiddenStart); // checks at once

  await adminSets(id, "cancelled");
  await expect(page.getByTestId("booking-status")).toHaveText("Cancelled", { timeout: 15_000 });
  const finalCount = polls.n;
  await page.waitForTimeout(12_000);
  expect(polls.n, "no polls after a final status").toBe(finalCount);
});

test("status route: 401 without a session, 404 for someone else's booking, no-store JSON for the owner", async ({ page, browser, request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "API test: run once");
  test.slow();
  await customerWithAddress(page);
  const id = await bookAc(page);

  const own = await page.request.get(`/api/bookings/${id}/status`);
  expect(own.status()).toBe(200);
  expect(own.headers()["cache-control"]).toContain("no-store");
  expect(await own.json()).toEqual({ status: "pending", updatedAt: expect.any(String), mechanic: null });

  expect((await request.get(`/api/bookings/${id}/status`)).status()).toBe(401);

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await customerWithAddress(otherPage);
  const res = await otherPage.request.get(`/api/bookings/${id}/status`);
  expect(res.status()).toBe(404);
  expect(res.headers()["cache-control"]).toContain("no-store");
  await other.close();
});
