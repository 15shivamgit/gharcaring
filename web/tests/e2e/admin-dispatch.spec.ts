import { expect, test, type Browser, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";

/*
 * AC-T04 (09 §6.1) "done when": ops can clear an unassigned booking in ≤ 3 clicks, and the queue's
 * counts match the dashboard. From the dispatch queue: "Offer to…" → Offer (the technician accepts
 * on their phone), and "Offer to…" → Assign; an assigned job that hasn't started shows At risk.
 *
 * Bookings get their map pin in MySQL (there is no map picker yet), with no dispatch round due, so
 * auto-dispatch stays out of the way. Each run uses its own random spot, far from other tests, and
 * its own city: the bookings and technicians are moved there and the ops manager covers only it, so
 * other tests' bookings never crowd the columns or change the counts.
 */

test.skip(({ isMobile }) => isMobile, "the desktop admin console; run once");

const KM = 1 / 111.195; // degrees of latitude per km (lib/utils/geo)
const POLLED = { timeout: 20_000 }; // a ~10 s poll, plus slack
const randomSpot = () => ({ lat: 20 + Math.random() * 2, lng: 80 + Math.random() * 3 });
const CITY = `E2E-${Math.random().toString(36).slice(2, 8)}`;

/** An ops manager for CITY only; returns their 10-digit number. */
async function opsManager(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Dispatch Desk", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Dispatch Desk"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'ops_manager', ?)", [id, JSON.stringify([CITY])]);
  return phone;
}

/** An approved AC technician, online with a fresh location `km` north of `spot`. */
async function onlineTechnician(page: Page, name: string, spot: { lat: number; lng: number }, km: number) {
  const id = await approvedPartner(page, name);
  await queryDb("INSERT INTO mechanic_skills (mechanic_id, category_id) SELECT ?, id FROM service_categories WHERE slug = 'ac-repair'", [id]);
  await queryDb("INSERT INTO mechanic_locations (mechanic_id, lat, lng, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))", [id, (spot.lat + km * KM).toFixed(6), spot.lng.toFixed(6)]);
  await queryDb("UPDATE mechanics SET is_online = 1, online_since = UTC_TIMESTAMP(3), base_city = ? WHERE id = ?", [CITY, id]);
  return id;
}

/** A pending AC booking in CITY pinned at `spot`, with no dispatch round due. */
async function pinnedBooking(browser: Browser, spot: { lat: number; lng: number }) {
  const { id } = await seedBooking(browser);
  await queryDb("UPDATE booking_offers SET status = 'withdrawn' WHERE booking_id = ? AND status = 'offered'", [id]);
  await queryDb("UPDATE bookings SET lat = ?, lng = ?, dispatch_retry_at = NULL, address_snapshot = JSON_SET(address_snapshot, '$.city', ?) WHERE id = ?", [
    spot.lat.toFixed(6),
    spot.lng.toFixed(6),
    CITY,
    id,
  ]);
  const [row] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  return { id, code: row!.code };
}

const counts = async (page: Page) => ({
  unassigned: Number(await page.getByTestId("count-unassigned").textContent()),
  offering: Number(await page.getByTestId("count-offering").textContent()),
  atRisk: Number(await page.getByTestId("count-at-risk").textContent()),
});

test("dispatch queue: Offer (accepted on the phone) and Assign, each in two clicks; At risk; counts as on the dashboard", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const spot = randomSpot();
  const partnerContext = await browser.newContext({ geolocation: { latitude: spot.lat, longitude: spot.lng }, permissions: ["geolocation"] });
  const helperContext = await browser.newContext();
  try {
    const partner = await partnerContext.newPage();
    const suresh = await onlineTechnician(partner, "Suresh Dispatch", spot, 0.5);
    const mahesh = await onlineTechnician(await helperContext.newPage(), "Mahesh Dispatch", spot, 1.5);
    const first = await pinnedBooking(browser, spot);
    const second = await pinnedBooking(browser, spot);

    await loginWithTestOtp(page, await opsManager());
    await expect(page).toHaveURL(/\/en\/admin$/);

    // The sidebar badge and the dashboard's link agree with the queue's columns.
    await expect(async () => {
      await page.goto("/en/admin");
      const text = await page.getByTestId("dispatch-counts").textContent();
      await page.getByTestId("attention-dispatch").click();
      await expect(page).toHaveURL(/\/en\/admin\/dispatch$/);
      const c = await counts(page);
      expect(text).toBe(`${c.unassigned} unassigned · ${c.offering} offers · ${c.atRisk} at risk`);
      await expect(page.getByRole("complementary").getByTestId("dispatch-badge")).toContainText(String(c.unassigned + c.atRisk));
    }).toPass({ timeout: 60_000 });

    const unassigned = page.getByTestId("dispatch-unassigned");
    const firstCard = unassigned.locator(`[data-booking="${first.id}"]`);
    await expect(firstCard).toContainText(first.code);
    await expect(firstCard.getByTestId("dispatch-reason")).toContainText("No technician free nearby yet");

    // Click 1: "Offer to…"; click 2: Offer → the card moves to Offers in progress.
    await firstCard.getByText("Offer to…").click();
    const picks = firstCard.getByTestId("dispatch-pick");
    await expect(picks.first()).toContainText("Suresh Dispatch");
    await expect(picks.first()).toContainText("Online");
    await expect(picks.first()).toContainText("500 m away");
    await firstCard.getByRole("button", { name: `Offer ${first.code} to Suresh Dispatch` }).click();
    const offered = page.getByTestId("dispatch-offering").locator(`[data-booking="${first.id}"]`);
    await expect(offered.getByTestId("offered-to")).toContainText("Offered to Suresh Dispatch");
    await expect(offered).toContainText("Sent by staff");
    await expect(offered).toContainText(/\d:\d\d left/);
    await expect(firstCard).toHaveCount(0);

    // Suresh's phone shows the offer; Accept → assigned, and the queue drops it on its next refresh.
    await partner.goto("/en/partner");
    const dialog = partner.getByRole("alertdialog", { name: "New job request" });
    await expect(dialog).toBeVisible(POLLED);
    await dialog.getByRole("button", { name: "Accept" }).click();
    await expect(partner).toHaveURL(new RegExp(`/en/partner/jobs/${first.id}$`));
    expect(await queryDb("SELECT status, mechanic_id FROM bookings WHERE id = ?", [first.id])).toEqual([{ status: "assigned", mechanic_id: suresh }]);
    await expect(offered).toHaveCount(0, POLLED);

    // The second booking: "Offer to…" → Assign to Mahesh.
    const secondCard = unassigned.locator(`[data-booking="${second.id}"]`);
    await secondCard.getByText("Offer to…").click();
    await secondCard.getByRole("button", { name: `Assign ${second.code} to Mahesh Dispatch` }).click();
    await expect(secondCard).toHaveCount(0);
    expect(await queryDb("SELECT status, mechanic_id FROM bookings WHERE id = ?", [second.id])).toEqual([{ status: "assigned", mechanic_id: mahesh }]);

    // Yesterday's assigned job that never started is At risk.
    await queryDb("UPDATE bookings SET scheduled_date = DATE_SUB(scheduled_date, INTERVAL 3 DAY) WHERE id = ?", [second.id]);
    await page.reload();
    const risky = page.getByTestId("dispatch-at-risk").locator(`[data-booking="${second.id}"]`);
    await expect(risky).toContainText("Technician: Mahesh Dispatch");
    await expect(risky).toContainText(/ late/);

    // The Sound switch is kept on this device.
    await page.getByRole("button", { name: "Sound" }).click();
    await expect(page.getByRole("button", { name: "Sound" })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByRole("button", { name: "Sound" })).toHaveAttribute("aria-pressed", "true");
  } finally {
    await partnerContext.close();
    await helperContext.close();
  }
});
