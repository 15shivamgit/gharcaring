import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { approvedPartner, bookAc, customerWithAddress, loginWithTestOtp, queryDb, removeServiceArea, serviceAreaAt, unusedTestNumber } from "./helpers";

/*
 * AC-T06 (09 §6.3) "done when": a paused mechanic receives no offers until the pause ends; the
 * warning appears in the partner app. (That the metrics match sample data is checked against fixed
 * rows in tests/db/430-partner-quality.test.ts.) Plus the Quality list and the dashboard's Needs
 * attention item for a technician below the thresholds.
 *
 * Staff screens on a desktop, so it runs once. The technician's phone and the customer's are their
 * own browser contexts; each run uses its own random spot and city, so nobody else is in range or
 * in the list.
 */

test.skip(({ isMobile }) => isMobile, "staff screens; run once on desktop");

const DEMO_ADMIN = "9999900001";
const KM = 1 / 111.045;
const CITY = `QUAL-${Math.random().toString(36).slice(2, 8)}`;
// A region no other spec uses.
const spot = { latitude: 20 + Math.random() * 1.5, longitude: 80 + Math.random() * 2 };
const offersOf = (bookingId: string) => queryDb<{ mechanic_id: string; status: string }>("SELECT mechanic_id, status FROM booking_offers WHERE booking_id = ? ORDER BY offered_at, id", [bookingId]);

/** An ops manager for CITY only; returns their number. */
async function opsManager(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Quality Desk", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Quality Desk"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'ops_manager', ?)", [id, JSON.stringify([CITY])]);
  return phone;
}

async function openSheetAndConfirm(page: Page, open: string, confirm: string, fill?: { label: string; text: string }, choose?: string, title = open) {
  await page.getByTestId("quality-actions").getByRole("button", { name: open }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  if (choose) await dialog.getByRole("radio", { name: choose }).check();
  if (fill) await dialog.getByLabel(fill.label).fill(fill.text);
  await dialog.getByRole("button", { name: confirm }).click();
  await expect(dialog).toBeHidden();
}

test("a paused technician gets no offers until the pause ends; the warning shows in the partner app until acknowledged", async ({ page, browser }) => {
  test.setTimeout(240_000);
  let area: string | undefined;
  const partnerContext = await browser.newContext();
  await partnerContext.grantPermissions(["geolocation"]);
  await partnerContext.setGeolocation({ latitude: spot.latitude + 0.5 * KM, longitude: spot.longitude, accuracy: 30 });
  const customerContext = await browser.newContext();
  const deskContext = await browser.newContext();
  try {
    // An online AC technician 500 m from where the customer will book.
    const partner = await partnerContext.newPage();
    const tech = await approvedPartner(partner, "Quality Technician");
    await queryDb("INSERT INTO mechanic_skills (mechanic_id, category_id) SELECT ?, id FROM service_categories WHERE slug = 'ac-repair'", [tech]);
    await queryDb("UPDATE mechanics SET base_city = ?, is_online = 1, online_since = UTC_TIMESTAMP(3) WHERE id = ?", [CITY, tech]);
    await queryDb("INSERT INTO mechanic_locations (mechanic_id, lat, lng, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))", [tech, (spot.latitude + 0.5 * KM).toFixed(6), spot.longitude.toFixed(6)]);

    // The owner warns them and pauses them for 4 hours from the partner page.
    await loginWithTestOtp(page, DEMO_ADMIN);
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.goto(`/en/admin/partners/${tech}`);
    await expect(page.getByTestId("partner-performance")).toBeVisible();
    await expect(page.getByTestId("pause-state")).toHaveText("Getting job offers normally.");
    await openSheetAndConfirm(page, "Give a warning", "Send warning", { label: "Warning note", text: "Please call the customer before you leave for the job." });
    await expect(page.getByRole("status")).toHaveText("Warning sent. They'll see it in the app.");
    await openSheetAndConfirm(page, "Pause from new offers", "Pause", { label: "Reason (for the record)", text: "Missed two jobs this week" }, "4 hours");
    await expect(page.getByTestId("pause-state")).toContainText("Paused from new offers until");

    // The partner app: the warning and the pause, and "I understand" clears the warning for good.
    await partner.goto("/en/partner");
    const warning = partner.getByTestId("quality-warning");
    await expect(warning).toContainText("Please call the customer before you leave for the job.");
    await expect(partner.getByTestId("quality-paused")).toContainText("You won't get new job offers until");
    await warning.getByRole("button", { name: "I understand" }).click();
    await expect(warning).toHaveCount(0);
    await partner.reload();
    await expect(partner.getByTestId("quality-paused")).toBeVisible();
    await expect(partner.getByTestId("quality-warning")).toHaveCount(0);

    // A customer books right next to them: while paused, no offer.
    const customer = await customerContext.newPage();
    const phone = await customerWithAddress(customer);
    await queryDb("UPDATE addresses SET lat = ?, lng = ? WHERE user_id = (SELECT id FROM profiles WHERE phone = ?)", [spot.latitude.toFixed(6), spot.longitude.toFixed(6), `+91${phone}`]);
    area = await serviceAreaAt(spot);
    const bookingId = await bookAc(customer);
    expect(await offersOf(bookingId)).toEqual([]);

    // The pause ends (staff end it early); the next round — due now, run by the customer's status poll — offers it to them.
    await openSheetAndConfirm(page, "End pause now", "End pause", undefined, undefined, "End the pause now?");
    await expect(page.getByTestId("pause-state")).toHaveText("Getting job offers normally.");
    await queryDb("UPDATE bookings SET dispatch_retry_at = UTC_TIMESTAMP(3) WHERE id = ?", [bookingId]);
    await expect.poll(() => offersOf(bookingId), { timeout: 30_000 }).toEqual([{ mechanic_id: tech, status: "offered" }]);
    await expect(partner.getByRole("alertdialog", { name: "New job request" })).toBeVisible({ timeout: 20_000 });

    // The history on the partner page, newest first; the warning was seen.
    await page.reload();
    const history = page.getByTestId("quality-history").locator("li");
    await expect(history.first()).toHaveAttribute("data-type", "unpause");
    expect(await history.evaluateAll((items) => items.map((li) => li.getAttribute("data-type")))).toEqual(["unpause", "pause", "warning"]);
    await expect(history.last()).toContainText("Seen");

    // Five offers that ran out (0% acceptance): below the thresholds for an ops manager of this city.
    for (let i = 0; i < 5; i++) {
      await queryDb(
        "INSERT INTO booking_offers (id, booking_id, mechanic_id, status, distance_m, offered_at, expires_at) VALUES (?, ?, ?, 'expired', 500, UTC_TIMESTAMP(3) - INTERVAL ? HOUR, UTC_TIMESTAMP(3) - INTERVAL ? HOUR)",
        [randomUUID(), bookingId, tech, i + 2, i + 1],
      );
    }
    const desk = await deskContext.newPage();
    await loginWithTestOtp(desk, await opsManager());
    await expect(desk).toHaveURL(/\/en\/admin$/);
    const item = desk.getByTestId("attention-quality");
    await expect(item).toContainText("1 technician below quality thresholds");
    await item.click();
    await expect(desk).toHaveURL(/\/en\/admin\/quality\?flagged=1$/);
    const row = desk.getByTestId("quality-row").filter({ visible: true });
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute("data-mechanic", tech);
    await expect(row.locator('[data-metric="acceptance"] [data-flagged]')).toContainText("0%");
    // (Technicians with no city yet are in every scope, so there may be a "No city yet" row too.)
    await expect(desk.locator(`[data-testid="quality-average"][data-city="${CITY}"]`).filter({ visible: true })).toContainText(`${CITY} average`);

    // Columns sort by URL: Acceptance worst (lowest) first, then flipped.
    await desk.getByRole("link", { name: "Acceptance" }).click();
    await expect(desk).toHaveURL(/sort=acceptance&dir=asc&flagged=1/);
    await expect(desk.getByRole("columnheader", { name: /Acceptance/ }).filter({ visible: true })).toHaveAttribute("aria-sort", "ascending");
    await desk.getByRole("link", { name: "Acceptance" }).filter({ visible: true }).click();
    await expect(desk).toHaveURL(/sort=acceptance&dir=desc&flagged=1/);
  } finally {
    await removeServiceArea(area);
    await partnerContext.close();
    await customerContext.close();
    await deskContext.close();
  }
});
