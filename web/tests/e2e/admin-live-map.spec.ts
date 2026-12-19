import { expect, test, type Browser, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";

/*
 * P5-T07 (07 §8) "done when": the admin sees the online technicians and the active bookings, and
 * polling pauses while the tab is hidden. An ops manager for a city of this run's own (so other
 * tests' rows stay out) opens the live map: the lists, the status filter, a travelling booking's
 * live point, and the 30 s poll stopping in a hidden tab. The drawn map needs the browser key
 * (owner check); the lists carry the same data.
 */

test.skip(({ isMobile }) => isMobile, "the desktop admin console; run once");

const CITY = `E2E-${Math.random().toString(36).slice(2, 8)}`;
const SPOT = { lat: 20 + Math.random() * 2, lng: 80 + Math.random() * 3 };

async function opsManager(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Map Desk", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Map Desk"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'ops_manager', ?)", [id, JSON.stringify([CITY])]);
  return phone;
}

/** An approved technician in CITY with a fresh location; online unless `online` is false. */
async function technician(page: Page, name: string, { online = true } = {}) {
  const id = await approvedPartner(page, name);
  await queryDb("INSERT INTO mechanic_locations (mechanic_id, lat, lng, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP(3))", [id, SPOT.lat.toFixed(6), (SPOT.lng + 0.01).toFixed(6)]);
  await queryDb("UPDATE mechanics SET is_online = ?, base_city = ? WHERE id = ?", [online ? 1 : 0, CITY, id]);
  return id;
}

/** A booking in CITY pinned near SPOT, moved to `status` (with no dispatch round due). */
async function booking(browser: Browser, status: string, mechanicId: string | null = null) {
  const { id } = await seedBooking(browser);
  await queryDb("UPDATE booking_offers SET status = 'withdrawn' WHERE booking_id = ? AND status = 'offered'", [id]);
  await queryDb(
    `UPDATE bookings SET status = ?, mechanic_id = ?, lat = ?, lng = ?, dispatch_retry_at = NULL, address_snapshot = JSON_SET(address_snapshot, '$.city', ?),
       journey_started_at = IF(? = 'on_the_way', UTC_TIMESTAMP(3), NULL) WHERE id = ?`,
    [status, mechanicId, SPOT.lat.toFixed(6), SPOT.lng.toFixed(6), CITY, status, id],
  );
  const [row] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  return { id, code: row!.code };
}

/** Pretends the tab is hidden (or shown again), as a switched tab would. */
const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

test("ops see the active bookings and technicians, filter them, follow a travelling one; the poll pauses while hidden", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const helper = await browser.newContext();
  const second = await browser.newContext();
  try {
    const helperPage = await helper.newPage();
    const online = await technician(helperPage, "Lakhan Online");
    const busy = await technician(await second.newPage(), "Bhola Busy", { online: false });
    const waiting = await booking(browser, "pending");
    const travelling = await booking(browser, "on_the_way", busy);
    await queryDb("INSERT INTO booking_live_location (booking_id, lat, lng, heading, speed_kmh, accuracy_m, updated_at) VALUES (?, ?, ?, 90, 18, 10, UTC_TIMESTAMP(3))", [
      travelling.id,
      SPOT.lat.toFixed(6),
      (SPOT.lng + 0.005).toFixed(6),
    ]);
    expect(online).toBeTruthy();

    // A technician can't open it.
    await helperPage.goto(`${new URL(helperPage.url()).origin}/en/admin/live-map`);
    await expect(helperPage).not.toHaveURL(/\/admin\/live-map/);

    await loginWithTestOtp(page, await opsManager());
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.getByRole("complementary").getByRole("link", { name: "Live map" }).click();
    await expect(page).toHaveURL(/\/en\/admin\/live-map$/);
    await expect(page.getByRole("heading", { level: 1, name: "Live map" })).toBeVisible();

    const bookings = page.getByTestId("lm-bookings").filter({ visible: true });
    await expect(page.getByRole("heading", { name: "Bookings (2)" })).toBeVisible();
    await expect(bookings.locator(`[data-booking="${waiting.code}"]`)).toContainText("Pending");
    await expect(bookings.locator(`[data-booking="${travelling.code}"]`)).toContainText("On the way");
    // Waiting first.
    await expect(bookings.locator("[data-booking]").first()).toHaveAttribute("data-booking", waiting.code);
    const techs = page.getByTestId("lm-technicians").filter({ visible: true });
    await expect(techs.locator('[data-technician="Lakhan Online"]')).toContainText("Online · location just now");
    await expect(techs.locator('[data-technician="Bhola Busy"]')).toContainText("On a job");

    // The status filter.
    await page.getByRole("combobox", { name: "Bookings" }).selectOption("travelling");
    await expect(page.getByRole("heading", { name: "Bookings (1)" })).toBeVisible();
    await expect(bookings.locator("[data-booking]")).toHaveCount(1);
    await page.getByRole("combobox", { name: "Bookings" }).selectOption("all");
    await expect(page.getByRole("heading", { name: "Bookings (2)" })).toBeVisible();

    // Follow the travelling booking.
    await bookings.locator(`[data-booking="${travelling.code}"]`).click();
    const panel = page.getByTestId("lm-selected");
    await expect(panel.getByRole("link", { name: travelling.code })).toHaveAttribute("href", `/en/admin/bookings/${travelling.id}`);
    await expect(panel).toContainText("Bhola Busy");
    await expect(panel.getByTestId("lm-live")).toHaveText("Live · updated just now");

    // Hidden: no polls for 35 s; shown again: one at once.
    await panel.getByRole("button", { name: "Close" }).click();
    const polls: number[] = [];
    page.on("request", (r) => {
      // The poll is a server action: a POST to the page with a Next-Action header.
      if (r.method() === "POST" && r.headers()["next-action"]) polls.push(Date.now());
    });
    await setHidden(page, true);
    await page.waitForTimeout(35_000);
    expect(polls).toEqual([]);
    await setHidden(page, false);
    await expect.poll(() => polls.length, { timeout: 5_000 }).toBe(1);
  } finally {
    await helper.close();
    await second.close();
  }
});
