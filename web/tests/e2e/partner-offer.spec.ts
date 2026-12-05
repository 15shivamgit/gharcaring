import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { approvedPartner, queryDb, seedBooking } from "./helpers";

/*
 * P4-T08 (08 "Partner — Offer"): an online partner's app shows a new job offer within ~10 s —
 * service, area (not the address), distance, slot, fee and a countdown — and Accept opens the
 * job. Reject closes it; an offer taken away says so; the countdown running out closes it.
 *
 * Bookings get no map pin until P4-T04, so the test pins one in MySQL and runs the dispatch cron.
 * Each test uses its own random spot far from Begusarai, so no other partner is in range.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts

test.skip(({ isMobile }) => !isMobile, "the partner on a phone; run once");

const randomSpot = () => ({ latitude: 21 + Math.random() * 3, longitude: 79 + Math.random() * 4, accuracy: 30 });

/** An approved AC technician, online, whose phone has sent its location from `spot`. */
async function onlinePartner(page: Page, spot: { latitude: number; longitude: number }, { clock = false } = {}) {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ ...spot, accuracy: 30 });
  const id = await approvedPartner(page);
  await queryDb("INSERT INTO mechanic_skills (mechanic_id, category_id) SELECT ?, id FROM service_categories WHERE slug = 'ac-repair'", [id]);
  if (clock) await page.clock.install(); // time runs normally; fastForward can run a countdown out
  await page.goto("/en/partner");
  const toggle = page.getByRole("switch", { name: "Online" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await queryDb("SELECT 1 FROM mechanic_locations WHERE mechanic_id = ?", [id])).length, { timeout: 20_000 }).toBe(1);
  return id;
}

/** Pins the booking at `spot` and lets the dispatch cron make an offer (clearing earlier ones). */
async function dispatchAt(request: APIRequestContext, bookingId: string, spot: { latitude: number; longitude: number }) {
  await queryDb("DELETE FROM booking_offers WHERE booking_id = ?", [bookingId]);
  await queryDb("UPDATE bookings SET lat = ?, lng = ?, dispatch_attempts = 0, dispatch_retry_at = UTC_TIMESTAMP(3) WHERE id = ?", [
    spot.latitude.toFixed(6),
    spot.longitude.toFixed(6),
    bookingId,
  ]);
  const run = await request.get("/api/cron/dispatch", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(run.status()).toBe(200);
  const [offer] = await queryDb<{ id: string; mechanic_id: string }>("SELECT id, mechanic_id FROM booking_offers WHERE booking_id = ? AND status = 'offered'", [bookingId]);
  expect(offer).toBeDefined();
  return offer!;
}

const offerStatus = async (offerId: string) => (await queryDb<{ status: string }>("SELECT status FROM booking_offers WHERE id = ?", [offerId]))[0]?.status;

test("a new offer appears within ~10 s with what's needed to decide; Accept opens the job", async ({ page, browser, request }) => {
  test.slow();
  const spot = randomSpot();
  const partnerId = await onlinePartner(page, spot);
  const booking = await seedBooking(browser);
  const offer = await dispatchAt(request, booking.id, spot);
  expect(offer.mechanic_id).toBe(partnerId);

  const dialog = page.getByRole("alertdialog", { name: "New job request" });
  await expect(dialog).toBeVisible({ timeout: 12_000 });
  await expect(dialog.getByTestId("offer-service")).toHaveText("AC Repair");
  await expect(dialog.getByTestId("offer-place")).toHaveText("Vishnupur, Begusarai · 50 m away");
  await expect(dialog.getByTestId("offer-when")).toContainText(/(Today|Tomorrow|\w{3}, \d{1,2} \w{3}) · \d/);
  await expect(dialog).toContainText(/Inspection ₹\d+ \+ repair/);
  // Not before accepting: the customer's name, number or street.
  await expect(dialog).not.toContainText("Ravi Kumar");
  await expect(dialog).not.toContainText("Ward 12");

  // The countdown runs.
  const seconds = dialog.getByTestId("offer-seconds");
  const first = Number(await seconds.textContent());
  expect(first).toBeGreaterThan(60);
  expect(first).toBeLessThanOrEqual(90);
  await expect.poll(async () => Number(await seconds.textContent()), { timeout: 5_000 }).toBeLessThan(first);

  await dialog.getByRole("button", { name: "Accept" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${booking.id}$`));
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page.getByText("Ward 12, Near Durga Mandir").filter({ visible: true })).toBeVisible();
  const [row] = await queryDb<{ status: string; mechanic_id: string }>("SELECT status, mechanic_id FROM bookings WHERE id = ?", [booking.id]);
  expect(row).toEqual({ status: "assigned", mechanic_id: partnerId });
  expect(await offerStatus(offer.id)).toBe("accepted");
});

test("Reject closes the offer; one taken away says so; the countdown running out closes it", async ({ page, browser, request }) => {
  test.slow();
  const spot = randomSpot();
  await onlinePartner(page, spot, { clock: true });
  const booking = await seedBooking(browser);
  const dialog = page.getByRole("alertdialog", { name: "New job request" });

  // Reject.
  const first = await dispatchAt(request, booking.id, spot);
  await expect(dialog).toBeVisible({ timeout: 12_000 });
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => offerStatus(first.id)).toBe("rejected");

  // Taken away while on screen (staff assigned someone else, or the customer cancelled).
  const second = await dispatchAt(request, booking.id, spot);
  await expect(dialog).toBeVisible({ timeout: 12_000 });
  await queryDb("UPDATE booking_offers SET status = 'withdrawn', responded_at = UTC_TIMESTAMP(3) WHERE id = ?", [second.id]);
  await expect(dialog.getByText("This job is no longer available.")).toBeVisible({ timeout: 12_000 });
  await expect(dialog.getByRole("button", { name: "Accept" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(dialog).toBeHidden();

  // Nobody answers: the ring runs out, "Time is up", then it closes by itself.
  await dispatchAt(request, booking.id, spot);
  await expect(dialog).toBeVisible({ timeout: 12_000 });
  await page.clock.fastForward("01:31");
  await expect(dialog.getByText("Time is up. The job will go to another technician.")).toBeVisible();
  await expect(dialog.getByTestId("offer-seconds")).toHaveText("0");
  await expect(dialog).toBeHidden({ timeout: 6_000 });
});

test("the offer route needs a technician's session", async ({ request, page }) => {
  expect((await request.get("/api/partner/offers")).status()).toBe(401);
  await approvedPartner(page, "Mohan Das");
  const res = await page.request.get("/api/partner/offers");
  expect(res.status()).toBe(200);
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(await res.json()).toEqual({ offer: null });
});
