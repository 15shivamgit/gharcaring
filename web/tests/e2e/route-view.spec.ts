import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, queryDb, seedBooking } from "./helpers";

/*
 * P5-T04 (07-module-live-tracking, "In-app route view"): on the way, the partner job detail shows
 * the Route card — the distance left and the next turn from the stored route, worked out on the
 * phone as it moves — and Google Maps only behind a note that tracking pauses. The route row is
 * put in MySQL with its 6 calls used up, so no Directions call is made (CI has no maps key; a real
 * key's free tier isn't spent). The drawn map needs the browser key (owner check).
 */

const START = { latitude: 25.4002, longitude: 86.1272 }; // ~2 km south of the pin
const TURN = { latitude: 25.4092, longitude: 86.1272 }; // the turn, ~1 km on
const NEAR = { latitude: 25.4132, longitude: 86.1272 }; // past the turn, ~550 m from the pin
const PIN = { latitude: 25.4182, longitude: 86.1272 };
const IST_NOW = "CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')";
const OPEN_DAY = `DATE(${IST_NOW} - INTERVAL 7 HOUR)`;

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

async function onTheWayJob(page: Page, browser: Parameters<typeof seedBooking>[0]) {
  const mechanicId = await approvedPartner(page);
  const { id } = await seedBooking(browser);
  await queryDb(
    `UPDATE bookings SET mechanic_id = ?, status = 'on_the_way', assigned_at = UTC_TIMESTAMP(3), journey_started_at = UTC_TIMESTAMP(3),
       scheduled_date = ${OPEN_DAY}, time_slot = '09_12', lat = ?, lng = ? WHERE id = ?`,
    [mechanicId, PIN.latitude, PIN.longitude, id],
  );
  const path = [START, TURN, PIN].map((p) => [p.latitude, p.longitude]);
  const steps = [
    { m: "depart", lat: START.latitude, lng: START.longitude },
    { m: "turn-right", lat: TURN.latitude, lng: TURN.longitude },
    { m: "arrive", lat: PIN.latitude, lng: PIN.longitude },
  ];
  await queryDb(
    `INSERT INTO booking_routes (booking_id, path, steps, distance_m, duration_s, fetched_at, calls, last_call_at)
     VALUES (?, ?, ?, 2000, 420, UTC_TIMESTAMP(3), 6, UTC_TIMESTAMP(3))`,
    [id, JSON.stringify(path), JSON.stringify(steps)],
  );
  return id;
}

const card = (page: Page) => page.getByTestId("route-card").filter({ visible: true });

test("the Route card shows the distance left and the next turn, and Google Maps only behind a note", async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  const id = await onTheWayJob(page, browser);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(START);
  const routeReads: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(`/api/bookings/${id}/route`)) routeReads.push(r.method());
  });

  await page.goto(`/en/partner/jobs/${id}`);
  await expect(card(page).getByRole("heading", { name: "Route" })).toBeVisible();
  await expect(card(page).getByTestId("route-main")).toHaveText("2 km left");
  await expect(card(page).getByTestId("route-next")).toHaveText("In 1 km: Turn right");
  expect(routeReads.every((m) => m === "GET")).toBe(true);
  expect(routeReads.length).toBeGreaterThanOrEqual(1);

  // The address section's Navigate link gives way to the card's guarded one.
  await expect(page.getByTestId("navigate")).toHaveCount(0);

  // Past the turn: the destination is next.
  await context.setGeolocation(NEAR);
  await expect(card(page).getByTestId("route-next")).toHaveText(/^Destination in \d+ m$/, { timeout: 20_000 });
  await expect(card(page).getByTestId("route-main")).toHaveText(/^\d+ m left$/);

  // Google Maps: a note first; "Stay here" closes it.
  await card(page).getByTestId("open-google").click();
  const note = card(page).getByTestId("google-note");
  await expect(note).toContainText("Live tracking pauses while Google Maps is open.");
  await expect(note.getByTestId("navigate")).toHaveAttribute(
    "href",
    "https://www.google.com/maps/dir/?api=1&destination=25.4182%2C86.1272&travelmode=two-wheeler",
  );
  await note.getByRole("button", { name: "Stay here" }).click();
  await expect(card(page).getByTestId("google-note")).toHaveCount(0);
  await expect(card(page).getByTestId("open-google")).toBeVisible();

  // The API answers the same route to the mechanic, and not to anyone signed out.
  const answer = await page.request.get(`/api/bookings/${id}/route`);
  expect(answer.status()).toBe(200);
  expect(answer.headers()["cache-control"]).toContain("no-store");
  expect(await answer.json()).toMatchObject({ status: "on_the_way", route: { distanceM: 2000, steps: [{ m: "depart" }, { m: "turn-right" }, { m: "arrive" }] } });
  const anon = await browser.newContext();
  expect((await anon.request.get(`${new URL(page.url()).origin}/api/bookings/${id}/route`)).status()).toBe(401);
  await anon.close();
});
