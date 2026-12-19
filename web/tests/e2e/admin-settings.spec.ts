import { expect, test } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P4-T10: the admin Settings page (a bad value is pointed out, a good one saved, a change made
 * meanwhile caught), and the dashboard's "Needs attention" list saying why a booking waits, with
 * the unassigned-alert and future-dispatch cron routes.
 */

const DEMO_ADMIN = "9999900001"; // db/seed/demo.ts
const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts

test.skip(({ isMobile }) => isMobile, "staff work on a computer; run once");

/** A stored setting (MySQL returns JSON parsed, MariaDB as text), or undefined for the default. */
async function stored(key: string): Promise<unknown> {
  const [row] = await queryDb<{ value: unknown }>("SELECT value FROM app_settings WHERE `key` = ?", [key]);
  if (!row) return undefined;
  return typeof row.value === "string" ? JSON.parse(row.value) : row.value;
}

async function restore(key: string, value: unknown) {
  if (value === undefined) await queryDb("DELETE FROM app_settings WHERE `key` = ?", [key]);
  else await queryDb("UPDATE app_settings SET value = ? WHERE `key` = ?", [JSON.stringify(value), key]);
}

test("admin edits settings: a bad value is pointed out, a good one saved, a change made meanwhile caught", async ({ page }) => {
  test.slow();
  // Commission only sizes ledger entries (P7-T04), which no other e2e test checks, so tests running now don't notice the change.
  const before = await stored("commission_percent");
  try {
    await loginWithTestOtp(page, DEMO_ADMIN);
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.getByRole("link", { name: "Settings" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/en\/admin\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    // Tabs (AC-T07): Flags first; a setting is filled in on its own tab.
    await expect(page.getByRole("tab", { name: "Flags" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Dispatch" }).click();
    await expect(page.getByTestId("settings-dispatch")).toContainText("Dispatch");

    // A value out of range: nothing saved, the field is marked and says why.
    const timeout = page.getByLabel("Offer timeout (seconds)");
    const loadedTimeout = await timeout.inputValue();
    await timeout.fill("10");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Check the highlighted settings.")).toBeVisible();
    await expect(timeout).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Enter a whole number from 30 to 600.")).toBeVisible();
    await timeout.fill(loadedTimeout);

    // A good value: saved, and still there after a reload.
    await page.getByRole("tab", { name: "Partners & payments" }).click();
    const commission = page.getByLabel("Commission (%)");
    const next = Number(await commission.inputValue()) === 25 ? 22 : 25;
    await commission.fill(String(next));
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved.")).toBeVisible();
    expect(await stored("commission_percent")).toBe(next);
    await page.reload();
    await page.getByRole("tab", { name: "Partners & payments" }).click();
    await expect(page.getByLabel("Commission (%)")).toHaveValue(String(next));

    // Someone else changes it meanwhile: nothing saved, and Reload shows their value.
    await page.getByLabel("Commission (%)").fill(String(next + 1));
    await queryDb("UPDATE app_settings SET value = ? WHERE `key` = 'commission_percent'", [JSON.stringify(next + 2)]);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText(/Someone changed these settings after you opened this page: Commission \(%\)\. Nothing was saved\./)).toBeVisible();
    expect(await stored("commission_percent")).toBe(next + 2);
    await page.getByRole("button", { name: "Reload" }).click();
    await page.getByRole("tab", { name: "Partners & payments" }).click();
    await expect(page.getByLabel("Commission (%)")).toHaveValue(String(next + 2));
  } finally {
    await restore("commission_percent", before);
  }
});

test("the dashboard says why a booking waits and links to it; the alert jobs need the cron secret", async ({ page, browser, request }) => {
  test.slow();
  const booking = await seedBooking(browser);
  // No map pin (as a staff booking or one with "location not confirmed", P4-T04): assigned by hand.
  // Older than anything else waiting, so it is among the 20 the dashboard lists.
  await queryDb("UPDATE bookings SET lat = NULL, lng = NULL, created_at = created_at - INTERVAL 30 DAY WHERE id = ?", [booking.id]);
  const [row] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [booking.id]);
  const code = row!.code;
  try {
    // The alert job: secret required; then one staff-only event for this booking, once.
    expect((await request.get("/api/cron/unassigned-alert")).status()).toBe(401);
    const alert = await request.get("/api/cron/unassigned-alert", { headers: { "x-cron-secret": CRON_SECRET } });
    expect(alert.status()).toBe(200);
    expect(alert.headers()["cache-control"]).toContain("no-store");
    await request.get("/api/cron/unassigned-alert", { headers: { "x-cron-secret": CRON_SECRET } });
    const alerts = await queryDb<{ payload: unknown }>("SELECT payload FROM booking_events WHERE booking_id = ? AND event = 'unassigned_alert'", [booking.id]);
    expect(alerts).toHaveLength(1);
    const payload = typeof alerts[0]!.payload === "string" ? JSON.parse(alerts[0]!.payload) : alerts[0]!.payload;
    expect(payload).toMatchObject({ reason: "no_pin" });

    // The daily future-dispatch job answers too (nothing of ours to restart: no pin).
    expect((await request.get("/api/cron/dispatch-future")).status()).toBe(401);
    const future = await request.get("/api/cron/dispatch-future", { headers: { "x-cron-secret": CRON_SECRET } });
    expect(future.status()).toBe(200);
    expect(await future.json()).toEqual({ restarted: expect.any(Number) });

    // The booking-reminders job (P6-T05; its timing is tested in tests/db/320-reminders).
    expect((await request.get("/api/cron/booking-reminders")).status()).toBe(401);
    const reminders = await request.get("/api/cron/booking-reminders", { headers: { "x-cron-secret": CRON_SECRET } });
    expect(reminders.status()).toBe(200);
    expect(reminders.headers()["cache-control"]).toContain("no-store");
    expect(await reminders.json()).toEqual({ reminded: expect.any(Number), alerted: expect.any(Number) });

    await loginWithTestOtp(page, DEMO_ADMIN);
    await expect(page).toHaveURL(/\/en\/admin$/);
    const item = page.getByTestId("stale-booking").filter({ hasText: code });
    await expect(item).toBeVisible();
    await expect(item.getByTestId("stale-reason")).toHaveText("No map pin — assign by hand");
    await item.click();
    await expect(page).toHaveURL(new RegExp(`/en/admin/bookings/${booking.id}$`));
    // The alert shows in the staff timeline.
    await expect(page.getByText("Waiting for staff — alert raised").filter({ visible: true })).toBeVisible();
  } finally {
    await queryDb("UPDATE bookings SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP(3) WHERE id = ?", [booking.id]);
  }
});
