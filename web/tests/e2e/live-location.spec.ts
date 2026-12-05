import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, bookAc, completeProfile, customerWithAddress, loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * P5-T01 (07-module-live-tracking §7): the live location route over HTTP. The assigned technician
 * posts their position while on the way, the booking's customer reads it, and anyone else signed
 * in gets 404 — the same as for a missing booking. The daily purge cron needs the secret.
 *
 * The technician is assigned and on the way in MySQL; the job screens have their own tests, and
 * the partner app starts sending in P5-T03.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const FIX = { lat: 25.41, lng: 86.12, heading: 90, speed: 5, accuracy: 12 }; // 5 m/s = 18 km/h

test.skip(({ isMobile }) => isMobile, "API checks; run once");

/** A signed-in customer with no bookings. */
async function strangerOn(page: Page) {
  await loginWithTestOtp(page, await unusedTestNumber());
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Someone Else");
  await expect(page).toHaveURL(/\/en\/app$/);
}

test("the assigned technician posts, the customer reads; anyone else signed in gets 404", async ({ page, browser, request }) => {
  test.slow();
  const missing = "/api/bookings/01900000-0000-7000-8000-000000000000/location";
  expect((await request.get(missing)).status()).toBe(401);
  expect((await request.post(missing, { data: FIX })).status()).toBe(401);

  const customerContext = await browser.newContext();
  const strangerContext = await browser.newContext();
  try {
    // The customer books; before the journey there is nothing to show.
    const customer = await customerContext.newPage();
    await customerWithAddress(customer);
    const id = await bookAc(customer);
    const url = `/api/bookings/${id}/location`;
    let read = await customer.request.get(url);
    expect(read.status()).toBe(200);
    expect(read.headers()["cache-control"]).toContain("no-store");
    expect(await read.json()).toEqual({ status: "pending", position: null, updatedAt: null, serverTime: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) });
    expect((await customer.request.get(missing)).status()).toBe(404);

    // The technician is assigned and sets off; their phone's point reaches the customer.
    const mechanicId = await approvedPartner(page);
    await queryDb("UPDATE bookings SET mechanic_id = ?, status = 'on_the_way', assigned_at = UTC_TIMESTAMP(3), journey_started_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, id]);
    const sent = await page.request.post(url, { data: FIX });
    expect(sent.status()).toBe(200);
    expect(sent.headers()["cache-control"]).toContain("no-store");
    expect(await sent.json()).toEqual({ saved: true, status: "on_the_way" });
    expect((await page.request.post(url, { data: { lat: 99, lng: 86 } })).status()).toBe(400);
    read = await customer.request.get(url);
    expect(await read.json()).toEqual({
      status: "on_the_way",
      position: { lat: 25.41, lng: 86.12, heading: 90, speedKmh: 18, accuracyM: 12 },
      updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      serverTime: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect((await page.request.get(url)).status()).toBe(200); // the technician too

    // Someone else signed in: 404 to read; a customer can't post (not even the booking's own).
    const stranger = await strangerContext.newPage();
    await strangerOn(stranger);
    expect((await stranger.request.get(url)).status()).toBe(404);
    expect((await stranger.request.post(url, { data: FIX })).status()).toBe(403);
    expect((await customer.request.post(url, { data: FIX })).status()).toBe(403);

    // The trip ends outside the services (as a bug would): the position is no longer shown,
    // and the daily purge (secret required) deletes the point.
    await queryDb("UPDATE bookings SET status = 'inspecting', started_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
    expect(await (await customer.request.get(url)).json()).toMatchObject({ status: "inspecting", position: null, updatedAt: null });
    expect((await request.get("/api/cron/purge-location-data")).status()).toBe(401);
    const purge = await request.get("/api/cron/purge-location-data", { headers: { "x-cron-secret": CRON_SECRET } });
    expect(purge.status()).toBe(200);
    expect((await purge.json()).purged).toBeGreaterThanOrEqual(1);
    expect(await queryDb("SELECT 1 FROM booking_live_location WHERE booking_id = ?", [id])).toHaveLength(0);
  } finally {
    await customerContext.close();
    await strangerContext.close();
  }
});
