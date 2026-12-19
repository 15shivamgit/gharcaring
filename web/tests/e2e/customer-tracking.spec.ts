import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, bookAc, customerWithAddress, queryDb, stubMapStyle } from "./helpers";

/*
 * P5-T06 (07 §4): the customer's live tracking card. The technician's phone (this test's page,
 * emulated GPS) shares its position; the customer, in a second browser, sees the distance and ETA
 * follow it, then the arrival banner with the start code, and the card goes once the job starts.
 * While live, the card's poll is the page's only one. The route (P5-T06) comes from a seeded
 * `booking_routes` row with its 6 Directions calls used up, so no test calls Ola (CI has no key; a
 * real key's free tier isn't spent) and the straight-line ETAs stay exact. The map (P5-T08) runs on
 * a blank stand-in for Ola's style (`stubMapStyle`), so the bike marker is real MapLibre in CI too;
 * how Ola's own map looks stays an owner check.
 */

const START = { latitude: 25.4002, longitude: 86.1272 }; // ~2 km south of the pin
const MID = { latitude: 25.4092, longitude: 86.1272 }; // ~1 km
const PIN = { latitude: 25.4182, longitude: 86.1272 };
const IST_NOW = "CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')";
const OPEN_DAY = `DATE(${IST_NOW} - INTERVAL 7 HOUR)`;
/** The customer polls every ~10 s and the phone sends every ~10 s. */
const POLLED = { timeout: 30_000 };

test.skip(({ isMobile }) => !isMobile, "the customer and partner apps on phones");

const eta = (page: Page) => page.getByTestId("journey-eta").filter({ visible: true });

/** The trip's route row with all 6 Directions calls used: `path` (or none) is what everyone reads. */
async function seedRoute(id: string, path: { latitude: number; longitude: number }[] | null = null) {
  await queryDb(
    `INSERT INTO booking_routes (booking_id, path, steps, distance_m, duration_s, fetched_at, calls, last_call_at)
     VALUES (?, ?, '[]', 0, 0, IF(? IS NULL, NULL, UTC_TIMESTAMP(3)), 6, UTC_TIMESTAMP(3))`,
    [id, path ? JSON.stringify(path.map((p) => [p.latitude, p.longitude])) : null, path ? 1 : null],
  );
}

test("the customer follows the technician: distance and ETA, the arrival banner, then the card goes", async ({ page, context, browser }) => {
  test.setTimeout(180_000); // two logins, a booking, and three ~10 s waits
  const customerContext = await browser.newContext();
  await stubMapStyle(customerContext);
  try {
    const customer = await customerContext.newPage();
    await customerWithAddress(customer);
    const id = await bookAc(customer);
    const mechanicId = await approvedPartner(page);
    await queryDb(
      `UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), scheduled_date = ${OPEN_DAY}, time_slot = '09_12', lat = ?, lng = ? WHERE id = ?`,
      [mechanicId, PIN.latitude, PIN.longitude, id],
    );
    await seedRoute(id);
    const otp = (await queryDb<{ otp: string }>("SELECT otp FROM booking_otps WHERE booking_id = ?", [id]))[0]!.otp;

    // The technician sets off ~2 km away.
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation(START);
    await page.goto(`/en/partner/jobs/${id}`);
    await page.getByTestId("job-action").click();
    await expect(page.getByTestId("job-status")).toHaveText("On the way");
    await expect.poll(async () => (await queryDb("SELECT 1 FROM booking_live_location WHERE booking_id = ?", [id])).length).toBe(1);

    // The customer: straight line × 1.4 at town speed (no route).
    await customer.goto(`/en/app/bookings/${id}`);
    await expect(customer.getByTestId("booking-status")).toHaveText("On the way");
    const statusPolls: string[] = [];
    customer.on("request", (r) => {
      if (r.url().endsWith(`/api/bookings/${id}/status`)) statusPolls.push(r.url());
    });
    await expect(eta(customer)).toHaveText("~10 min · 2.8 km");
    await expect(customer.getByTestId("journey-call")).toHaveCount(0); // fresh: the technician card has Call
    // The map shows the bike where the phone is.
    const bike = customer.getByTestId("tracking-map").filter({ visible: true }).getByTestId("map-vehicle");
    await expect(bike).toBeVisible({ timeout: 20_000 });
    const before = (await bike.boundingBox())!;

    // 1 km on: the customer's card follows.
    await context.setGeolocation(MID);
    await expect(eta(customer)).toHaveText(/^~\d+ min · 1\.4 km$/, POLLED);
    // The bike moves north (up) on the map; the map stays put, as both points are in view.
    await expect.poll(async () => (await bike.boundingBox())?.y ?? before.y, POLLED).toBeLessThan(before.y - 20);
    expect(Math.abs((await bike.boundingBox())!.x - before.x)).toBeLessThan(5);

    // At the door: the banner with the start code.
    await context.setGeolocation(PIN);
    await page.getByTestId("job-action").click();
    await expect(page.getByTestId("job-status")).toHaveText("Arrived");
    await expect(customer.getByTestId("booking-status")).toHaveText("Arrived", POLLED);
    await expect(customer.getByTestId("journey-arrived").filter({ visible: true })).toHaveText(`Your technician has arrived — share code ${otp}`);
    expect(statusPolls).toEqual([]); // one poll per page while live: the card's

    // The code is accepted: the card goes, and the status poll is back.
    await page.getByTestId("job-action").click();
    await page.getByTestId("start-code-digit").first().fill(otp);
    await page.getByRole("button", { name: "Start job" }).click();
    await expect(page.getByTestId("job-status")).toHaveText("Inspecting");
    await expect(customer.getByTestId("booking-status")).toHaveText("Inspecting", POLLED);
    await expect(customer.getByTestId("journey-live")).toHaveCount(0);
    await expect(customer.getByTestId("journey-arrived")).toHaveCount(0);
    await expect.poll(() => statusPolls.length, POLLED).toBeGreaterThan(0);
  } finally {
    await customerContext.close();
  }
});

test("an old point says so with Call; no point, waiting; very old, not available; no pin, no ETA", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const customerContext = await browser.newContext();
  try {
    const customer = await customerContext.newPage();
    await customerWithAddress(customer);
    const id = await bookAc(customer);
    const mechanicId = await approvedPartner(page);
    const [mechanic] = await queryDb<{ phone: string }>("SELECT phone FROM profiles WHERE id = ?", [mechanicId]);
    // On the way for 2 min, and the phone hasn't sent anything (as when location is blocked).
    await queryDb(
      `UPDATE bookings SET mechanic_id = ?, status = 'on_the_way', assigned_at = UTC_TIMESTAMP(3), journey_started_at = UTC_TIMESTAMP(3) - INTERVAL 2 MINUTE,
         scheduled_date = ${OPEN_DAY}, time_slot = '09_12', lat = ?, lng = ? WHERE id = ?`,
      [mechanicId, PIN.latitude, PIN.longitude, id],
    );
    await seedRoute(id);
    const live = customer.getByTestId("journey-live").filter({ visible: true });
    const call = customer.getByTestId("journey-call").filter({ visible: true });

    await customer.goto(`/en/app/bookings/${id}`);
    await expect(eta(customer)).toHaveText("Waiting for your technician's location…");
    await expect(call).toHaveAttribute("href", `tel:${mechanic!.phone}`);

    // A point from 90 s ago: the ETA from it, "Last updated", Call.
    await queryDb(
      "INSERT INTO booking_live_location (booking_id, lat, lng, heading, speed_kmh, accuracy_m, updated_at) VALUES (?, ?, ?, 0, 18, 10, UTC_TIMESTAMP(3) - INTERVAL 90 SECOND)",
      [id, START.latitude, START.longitude],
    );
    await expect(customer.getByTestId("journey-updated")).toHaveText("Last updated 1 min ago", POLLED);
    await expect(eta(customer)).toHaveText("~10 min · 2.8 km");
    await expect(call).toHaveText("Call technician");

    // Over 5 min old: not available.
    await queryDb("UPDATE booking_live_location SET updated_at = UTC_TIMESTAMP(3) - INTERVAL 6 MINUTE WHERE booking_id = ?", [id]);
    await expect(live).toHaveAttribute("data-kind", "lost", POLLED);
    await expect(eta(customer)).toHaveText("Location not available right now");

    // Hindi.
    await customer.goto(`/hi/app/bookings/${id}`);
    await expect(eta(customer)).toHaveText("अभी लोकेशन उपलब्ध नहीं है");

    // A fresh point but no pin on the address (saved before the map picker): no distance, no ETA.
    await queryDb("UPDATE booking_live_location SET updated_at = UTC_TIMESTAMP(3) WHERE booking_id = ?", [id]);
    await queryDb("UPDATE bookings SET lat = NULL, lng = NULL WHERE id = ?", [id]);
    await customer.goto(`/en/app/bookings/${id}`);
    await expect(eta(customer)).toHaveText("Your technician is on the way");
  } finally {
    await customerContext.close();
  }
});

test("with the trip's route: the ETA follows the road, read once a minute", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const customerContext = await browser.newContext();
  try {
    const customer = await customerContext.newPage();
    await customerWithAddress(customer);
    const id = await bookAc(customer);
    const mechanicId = await approvedPartner(page);
    await queryDb(
      `UPDATE bookings SET mechanic_id = ?, status = 'on_the_way', assigned_at = UTC_TIMESTAMP(3), journey_started_at = UTC_TIMESTAMP(3),
         scheduled_date = ${OPEN_DAY}, time_slot = '09_12', lat = ?, lng = ? WHERE id = ?`,
      [mechanicId, PIN.latitude, PIN.longitude, id],
    );
    await queryDb(
      "INSERT INTO booking_live_location (booking_id, lat, lng, heading, speed_kmh, accuracy_m, updated_at) VALUES (?, ?, ?, 0, 18, 10, UTC_TIMESTAMP(3))",
      [id, START.latitude, START.longitude],
    );
    // A dog-leg: ~500 m east, 2 km north, ~500 m back west — ~3 km by road against 2 km straight.
    const east = PIN.longitude + 0.005;
    await seedRoute(id, [START, { latitude: START.latitude, longitude: east }, { latitude: PIN.latitude, longitude: east }, PIN]);
    const routeReads: string[] = [];
    customer.on("request", (r) => {
      if (r.url().endsWith(`/api/bookings/${id}/route`)) routeReads.push(r.method());
    });

    await customer.goto(`/en/app/bookings/${id}`);
    await expect(eta(customer)).toHaveText("~11 min · 3 km", POLLED);
    expect(routeReads).toEqual(["GET"]);

    // Its answer is the customer's to read, and nobody else's.
    const answer = await customer.request.get(`/api/bookings/${id}/route`);
    expect(answer.status()).toBe(200);
    expect((await answer.json()).route.path).toHaveLength(4);
    expect((await page.request.get(`/api/bookings/${id}/route`)).status()).toBe(200); // the assigned technician
    const stranger = await browser.newContext();
    expect((await stranger.request.get(`${new URL(customer.url()).origin}/api/bookings/${id}/route`)).status()).toBe(401);
    await stranger.close();
  } finally {
    await customerContext.close();
  }
});
