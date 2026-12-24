import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P6-T10 (05 §3.1, 09 §4 / §6.1): staff see each SMS in the booking's timeline and a panel to send
 * one again (here SMS isn't set up: E2E never calls MSG91); the dashboard counts SMS per month;
 * Settings has the SMS switch and price. Sending itself is covered by tests/db/340-sms.test.ts.
 */

const DEMO_ADMIN = "9999900001"; // db/seed/demo.ts

/** India-time month, `YYYY-MM`. */
const monthIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);

test("staff: the SMS in the timeline, the resend panel, the monthly count, the settings", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "staff screens; run once");
  test.slow();
  const { id } = await seedBooking(browser);
  const [customer] = await queryDb<{ customer_id: string }>("SELECT customer_id FROM bookings WHERE id = ?", [id]);
  const smsId = randomUUID();
  await queryDb(
    "INSERT INTO sms_messages (id, user_id, booking_id, template, status, attempts, sent_at, provider_ref) VALUES (?, ?, ?, 'booking_confirmed', 'sent', 1, UTC_TIMESTAMP(3), 'e2e')",
    [smsId, customer!.customer_id, id],
  );
  await queryDb("INSERT INTO booking_events (booking_id, actor_type, event, payload) VALUES (?, 'system', 'sms_sent', ?)", [id, JSON.stringify({ template: "booking_confirmed", smsId })]);

  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);

  // Dashboard: this month's count is what MySQL says.
  const [count] = await queryDb<{ n: number }>(
    "SELECT COUNT(*) AS n FROM sms_messages WHERE status = 'sent' AND channel = 'sms' AND DATE_FORMAT(DATE_ADD(sent_at, INTERVAL 330 MINUTE), '%Y-%m') = ?",
    [monthIST()],
  );
  const usage = page.getByTestId("sms-usage");
  await expect(usage.getByRole("heading", { name: "SMS & WhatsApp sent" })).toBeVisible();
  await expect(usage.locator(`tr[data-month="${monthIST()}"] td`).nth(1)).toHaveText(String(count!.n));
  await expect(usage.locator("tbody tr")).toHaveCount(6);

  // Booking page: "SMS sent" with the template in the timeline; the panel says SMS isn't set up.
  await page.goto(`/en/admin/bookings/${id}`);
  const entry = page.locator('[data-testid="admin-timeline"] li[data-event="sms_sent"]');
  await expect(entry).toContainText("SMS sent");
  await expect(entry).toContainText("Booking confirmed + track link");
  const panel = page.getByTestId("booking-sms");
  await expect(panel.getByRole("heading", { name: "SMS to the customer" })).toBeVisible();
  await expect(panel).toContainText("SMS isn't set up on this server yet");
  await expect(panel.getByRole("button")).toHaveCount(0);

  // Settings: the SMS group with its switch and price (₹0.25 by default).
  await page.goto("/en/admin/settings");
  const sms = page.getByTestId("settings-sms");
  await expect(sms).toContainText("Status SMS to customers");
  await expect(sms.getByLabel("Price of one SMS (₹)")).toHaveValue("0.25");
});
