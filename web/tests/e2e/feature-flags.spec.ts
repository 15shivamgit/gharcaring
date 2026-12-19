import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { approvedPartner, bookAc, customerWithAddress, loginWithTestOtp, queryDb, removeServiceArea, serviceAreaAt, unusedTestNumber } from "./helpers";

/*
 * AC-T07 (09 §6.8) "done when": turning off auto-dispatch sends new bookings to the manual queue;
 * maintenance mode shows the banner and blocks bookings with the message.
 *
 * These switches are site-wide, so this file runs in its own Playwright project ("flags") after
 * every other test, one test at a time, and switches back in `finally`. The switches are changed
 * through the Settings page, like staff would — that also refreshes the cached public settings.
 */

test.describe.configure({ mode: "serial" });

const DEMO_ADMIN = "9999900001";
const KM = 1 / 111.195;
const randomSpot = () => ({ lat: 22 + Math.random() * 2, lng: 83 + Math.random() * 3 });
const CITY = `FLAG-${Math.random().toString(36).slice(2, 8)}`;

/** An ops manager for CITY only (so other tests' bookings don't crowd the queue); returns their number. */
async function opsManager(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Flag Desk", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Flag Desk"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'ops_manager', ?)", [id, JSON.stringify([CITY])]);
  return phone;
}

/** Settings → Flags: set one switch and save. */
async function setFlag(page: Page, label: string, on: boolean) {
  await page.goto("/en/admin/settings");
  await page.getByRole("tab", { name: "Flags" }).click();
  const box = page.getByRole("tabpanel", { name: "Flags" }).getByLabel(label, { exact: true });
  await box.setChecked(on);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText(/^(Settings saved\.|Nothing changed\.)$/)).toBeVisible();
}

test("auto-dispatch off: a new booking isn't offered to the technician next door; it waits in the dispatch queue", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const spot = randomSpot();
  let area: string | undefined;
  const partnerContext = await browser.newContext();
  const customerContext = await browser.newContext();
  const deskContext = await browser.newContext();
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  try {
    // An online AC technician 500 m from the customer: auto-dispatch would offer them the job at once.
    const tech = await approvedPartner(await partnerContext.newPage(), "Flag Technician");
    await queryDb("INSERT INTO mechanic_skills (mechanic_id, category_id) SELECT ?, id FROM service_categories WHERE slug = 'ac-repair'", [tech]);
    await queryDb("INSERT INTO mechanic_locations (mechanic_id, lat, lng, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))", [tech, (spot.lat + 0.5 * KM).toFixed(6), spot.lng.toFixed(6)]);
    await queryDb("UPDATE mechanics SET is_online = 1, online_since = UTC_TIMESTAMP(3) WHERE id = ?", [tech]);

    await setFlag(page, "Auto-dispatch", false);

    const customer = await customerContext.newPage();
    const phone = await customerWithAddress(customer);
    await queryDb("UPDATE addresses SET lat = ?, lng = ? WHERE user_id = (SELECT id FROM profiles WHERE phone = ?)", [spot.lat.toFixed(6), spot.lng.toFixed(6), `+91${phone}`]);
    area = await serviceAreaAt({ latitude: spot.lat, longitude: spot.lng });
    const bookingId = await bookAc(customer);
    expect(await queryDb("SELECT id FROM booking_offers WHERE booking_id = ?", [bookingId])).toEqual([]);
    expect(await queryDb("SELECT status, dispatch_attempts FROM bookings WHERE id = ?", [bookingId])).toEqual([{ status: "pending", dispatch_attempts: 0 }]);

    // Seen by a desk that covers only this run's city, so the card isn't pushed past the column's 50.
    await queryDb("UPDATE bookings SET address_snapshot = JSON_SET(address_snapshot, '$.city', ?) WHERE id = ?", [CITY, bookingId]);
    const desk = await deskContext.newPage();
    await loginWithTestOtp(desk, await opsManager());
    await desk.goto("/en/admin/dispatch");
    await expect(desk.getByTestId("auto-dispatch-off")).toBeVisible();
    const card = desk.getByTestId("dispatch-unassigned").locator(`[data-booking="${bookingId}"]`);
    await expect(card.getByTestId("dispatch-reason")).toHaveText("Auto-dispatch is off — assign by hand");
  } finally {
    await removeServiceArea(area);
    await setFlag(page, "Auto-dispatch", true);
    await partnerContext.close();
    await customerContext.close();
    await deskContext.close();
  }
  await page.goto("/en/admin/dispatch");
  await expect(page.getByTestId("auto-dispatch-off")).toHaveCount(0);
});

test("maintenance mode: the banner on the website and app, and the booking wizard shows the message instead", async ({ page, browser }) => {
  test.slow();
  const message = "We're doing some maintenance, so new bookings are paused for a short while. Please try again soon.";
  const visitorContext = await browser.newContext();
  const customerContext = await browser.newContext();
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  try {
    await setFlag(page, "Maintenance mode", true);

    const visitor = await visitorContext.newPage();
    await visitor.goto("/en");
    await expect(visitor.getByTestId("maintenance-banner")).toHaveText(message);

    const customer = await customerContext.newPage();
    await customerWithAddress(customer);
    await customer.goto("/en/app/book/ac-repair");
    const paused = customer.getByTestId("booking-paused");
    await expect(paused).toContainText("Bookings are paused");
    await expect(paused).toContainText(message);
    await expect(customer.getByRole("button", { name: "Not cooling", exact: true })).toHaveCount(0);
    await expect(customer.getByTestId("maintenance-banner")).toBeVisible();

    // Staff phone bookings still work, with a note.
    await page.goto("/en/admin/bookings/new");
    await expect(page.getByTestId("nb-maintenance")).toBeVisible();
  } finally {
    await setFlag(page, "Maintenance mode", false);
  }
  const visitor = await visitorContext.newPage();
  await visitor.goto("/en");
  await expect(visitor.getByTestId("maintenance-banner")).toHaveCount(0);
  await visitorContext.close();
  // Switched back: the wizard is open again.
  const customer = customerContext.pages()[0]!;
  await customer.goto("/en/app/book/ac-repair");
  await expect(customer.getByRole("button", { name: "Not cooling", exact: true })).toBeVisible();
  await expect(customer.getByTestId("maintenance-banner")).toHaveCount(0);
  await customerContext.close();
});
