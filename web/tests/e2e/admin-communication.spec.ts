import { devices, expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";

/*
 * AC-T08 (09 §6.6) "done when": editing the "on the way" text changes the next notification without
 * a deploy; a scheduled broadcast to a city's partners arrives at its time. The time is reached by
 * moving `scheduled_at` back in MySQL and calling the cron route, as Hostinger's cron would.
 *
 * Staff screens on a desktop, so it runs once. The technician's phone and the customer's are their
 * own browser contexts. The template edit is site-wide: it goes back to the default at the end.
 */

test.skip(({ isMobile }) => isMobile, "staff screens; run once on desktop");

const DEMO_ADMIN = "9999900001";
const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const IST_NOW = "CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')";
/** A date whose 9 AM slot is already open for Start journey (from 7 AM IST), whatever the hour. */
const OPEN_DAY = `DATE(${IST_NOW} - INTERVAL 7 HOUR)`;
const PIN = { latitude: 25.4182, longitude: 86.1272 };
const CITY = `COMMS-${Math.random().toString(36).slice(2, 8)}`;

const visible = (page: Page, testId: string) => page.getByTestId(testId).filter({ visible: true });

/** An ops manager for CITY only; returns their number. */
async function opsManager(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Comms Desk", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Comms Desk"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'ops_manager', ?)", [id, JSON.stringify([CITY])]);
  return phone;
}

async function backToDefault(page: Page) {
  await page.goto("/en/admin/communication/templates/journey_started");
  const reset = page.getByTestId("template-versions").getByRole("button", { name: "Back to default" });
  if ((await reset.count()) === 0) return;
  await reset.click();
  await page.getByRole("dialog", { name: "Use the default text again?" }).getByRole("button", { name: "Use the default" }).click();
  await expect(page.getByText("The default text is in use again.")).toBeVisible();
}

test("an edited 'on the way' text is what the customer gets when the technician starts the journey", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const marker = Math.random().toString(36).slice(2, 7).toUpperCase();
  const partnerContext = await browser.newContext({ ...devices["Pixel 7"] });
  await partnerContext.grantPermissions(["geolocation"]);
  await partnerContext.setGeolocation(PIN);
  const customerContext = await browser.newContext({ ...devices["Pixel 7"] });
  try {
    // The owner edits the English text, with variables from the chips.
    await loginWithTestOtp(page, DEMO_ADMIN);
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.getByRole("complementary").getByRole("link", { name: "Communication" }).click();
    await expect(page).toHaveURL(/\/en\/admin\/communication$/);
    const row = page.locator('[data-type="journey_started"]');
    await expect(row).toContainText("Default");
    await row.getByRole("link", { name: /Edit/ }).click();
    await expect(page).toHaveURL(/\/templates\/journey_started$/);
    const editor = page.getByTestId("template-editor");
    const title = page.getByLabel("Title (English)");
    await title.fill(`On the way ${marker}: `);
    await page.getByRole("button", { name: "{name}" }).click();
    await expect(title).toHaveValue(`On the way ${marker}: {name}`);
    await expect(page.getByTestId("preview-en")).toContainText(`On the way ${marker}: Suresh Paswan`);
    // A variable it can't fill is refused before saving.
    await page.getByLabel("Message (English)").fill("{distance} away");
    await expect(editor.getByRole("alert")).toContainText("can't fill {distance}");
    await page.getByLabel("Message (English)").fill("Booking {code}: your technician has left.");
    await page.getByLabel("Note (optional)").fill("e2e");
    // The owner has no phone with notifications on here.
    await page.getByRole("button", { name: "Send test to me" }).click();
    await expect(editor.getByRole("alert")).toContainText("None of your phones has notifications on");
    await page.getByRole("button", { name: "Save and use from now" }).click();
    await expect(editor.getByRole("status")).toContainText("Saved.");
    await expect(page.getByTestId("template-versions").getByText("In use")).toBeVisible();

    // A technician starts the journey to a customer's booking.
    const partner = await partnerContext.newPage();
    const tech = await approvedPartner(partner, "Mukesh Yadav");
    const { id, phone } = await seedBooking(browser);
    await queryDb(
      `UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), scheduled_date = ${OPEN_DAY}, time_slot = '09_12', lat = ?, lng = ? WHERE id = ?`,
      [tech, PIN.latitude, PIN.longitude, id],
    );
    await partner.goto(`/en/partner/jobs/${id}`);
    await expect(visible(partner, "job-action")).toHaveText("Start journey");
    await visible(partner, "job-action").click();
    await expect(visible(partner, "job-status")).toHaveText("On the way");

    // The customer's notification has the new text, filled in.
    const customer = await customerContext.newPage();
    await loginWithTestOtp(customer, phone);
    await customer.goto("/en/app/notifications");
    const code = (await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]))[0]!.code;
    await expect(visible(customer, "notification").first()).toContainText(`On the way ${marker}: Mukesh Yadav`);
    await expect(visible(customer, "notification").first()).toContainText(`Booking ${code}: your technician has left.`);
  } finally {
    await backToDefault(page);
    await queryDb("UPDATE message_templates SET is_active = 0 WHERE event = 'journey_started'");
    await partnerContext.close();
    await customerContext.close();
  }
});

test("a broadcast scheduled for a city's partners arrives at its time, not before", async ({ page, browser, request }) => {
  test.setTimeout(180_000);
  const partnerContext = await browser.newContext({ ...devices["Pixel 7"] });
  try {
    const partner = await partnerContext.newPage();
    const tech = await approvedPartner(partner, "Broadcast Technician");
    await queryDb("UPDATE mechanics SET base_city = ? WHERE id = ?", [CITY, tech]);

    // A desk for that city schedules it for tomorrow 10:00 India time.
    await loginWithTestOtp(page, await opsManager());
    await page.goto("/en/admin/communication/broadcasts");
    await page.getByRole("link", { name: "New broadcast" }).click();
    await expect(page.getByRole("checkbox", { name: CITY })).toBeChecked();
    await expect(page.getByTestId("broadcast-estimate")).toHaveText("Reaches about 1");
    await page.getByLabel("Title").first().fill("Training on Sunday");
    await page.getByLabel("Message").first().fill("Come to the hub at 10 am.");
    await page.getByLabel("Title").nth(1).fill("रविवार को ट्रेनिंग");
    await page.getByLabel("Message").nth(1).fill("सुबह 10 बजे हब आएँ।");
    await page.getByLabel("Link (optional)").fill("/partner/jobs");
    await page.getByRole("radio", { name: "Schedule" }).check();
    const tomorrow = (await queryDb<{ d: string }>(`SELECT DATE_FORMAT(${IST_NOW} + INTERVAL 1 DAY, '%Y-%m-%d') AS d`))[0]!.d;
    await page.getByLabel("Date and time (India)").fill(`${tomorrow}T10:00`);
    await page.getByRole("button", { name: "Schedule broadcast" }).click();
    await expect(page).toHaveURL(/\/en\/admin\/communication\/broadcasts$/);
    const item = page.getByTestId("broadcast-list").locator("li", { hasText: "Training on Sunday" });
    await expect(item).toContainText("Scheduled");
    await expect(item).toContainText(`Partners · ${CITY}`);
    const [b] = await queryDb<{ id: string; at: string }>("SELECT id, DATE_FORMAT(CONVERT_TZ(scheduled_at, '+00:00', '+05:30'), '%Y-%m-%d %H:%i') AS at FROM broadcasts WHERE audience_key = ?", [`partners|${CITY}|`]);
    expect(b!.at).toBe(`${tomorrow} 10:00`);

    // Before its time the cron leaves it.
    expect((await request.get("/api/cron/broadcasts")).status()).toBe(401);
    const early = await request.get("/api/cron/broadcasts", { headers: { "x-cron-secret": CRON_SECRET } });
    expect(early.ok()).toBe(true);
    expect((await queryDb<{ status: string }>("SELECT status FROM broadcasts WHERE id = ?", [b!.id]))[0]!.status).toBe("scheduled");

    // Its time comes: the next cron run sends it.
    await queryDb("UPDATE broadcasts SET scheduled_at = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE id = ?", [b!.id]);
    const run = await request.get("/api/cron/broadcasts", { headers: { "x-cron-secret": CRON_SECRET } });
    expect((await run.json()).sent).toBeGreaterThanOrEqual(1);
    await page.reload();
    await expect(item).toContainText("Sent");
    await expect(item.getByTestId("reached")).toHaveText("Reached: 1");

    // The technician has it in their Alerts; a tap opens the link.
    await partner.goto("/en/partner/notifications");
    const notice = visible(partner, "notification").filter({ hasText: "Training on Sunday" });
    await expect(notice).toContainText("Come to the hub at 10 am.");
    await notice.click();
    await expect(partner).toHaveURL(/\/en\/partner\/jobs$/);
  } finally {
    await partnerContext.close();
  }
});
