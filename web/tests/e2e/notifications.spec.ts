import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, bookAc, customerWithAddress, queryDb } from "./helpers";

/*
 * P6-T04: the notification centre (FR-A-08, 08 §1.3–§1.4) — the Alerts tab and its unread badge,
 * the list grouped by day, a tap opening the page and marking it read, and "Mark all read".
 * The badge asks when the app opens and every 60 s, so the tests reload instead of waiting.
 */

const appNav = (page: Page) => page.getByRole("navigation", { name: "App navigation" });
const badge = (page: Page) => appNav(page).getByTestId("unread-badge");
const items = (page: Page) => page.getByTestId("notification").filter({ visible: true });

async function unreadOf(userId: string) {
  const [row] = await queryDb<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", [userId]);
  return Number(row!.n);
}

test("customer: empty, then the booking's notification with the badge; a tap opens it, Mark all read clears the rest", async ({ page }) => {
  test.slow(); // sign-up, an address and a booking first
  const phone = await customerWithAddress(page);
  const [me] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);

  await appNav(page).getByRole("link", { name: "Alerts" }).click();
  await expect(page).toHaveURL(/\/en\/app\/notifications$/);
  await expect(page.getByText("Updates about your bookings will show up here.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark all read" })).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);

  // "Booking confirmed" is the one notification about your own action (06 §13).
  const bookingId = await bookAc(page);
  // And an older copy from yesterday, for the day groups and "Mark all read".
  await queryDb(
    `INSERT INTO notifications (id, user_id, type, title_key, body_key, params, booking_id, push_status, created_at)
     SELECT UUID(), user_id, type, title_key, body_key, params, booking_id, 'skipped', created_at - INTERVAL 1 DAY
     FROM notifications WHERE user_id = ? AND type = 'booking_created'`,
    [me!.id],
  );
  await page.reload();
  await expect(badge(page)).toHaveText("2");
  // The count is a screen-reader-only part after the label (P8-T11); the browser may put a space before its comma.
  await expect(appNav(page).getByRole("link", { name: /^Alerts ?, 2 unread$/ })).toBeVisible();

  await appNav(page).getByRole("link", { name: /^Alerts/ }).click();
  await expect(page).toHaveURL(/\/en\/app\/notifications$/);
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Yesterday" })).toBeVisible();
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).first()).toContainText("Booking confirmed");
  await expect(items(page).first()).toContainText("AC Repair");
  await expect(page.locator('[data-testid="notification"][data-unread="true"]').filter({ visible: true })).toHaveCount(2);

  // A tap opens the booking and marks that one read; the badge follows at once.
  await items(page).first().click();
  await expect(page).toHaveURL(new RegExp(`/en/app/bookings/${bookingId}$`));
  await expect(badge(page)).toHaveText("1");
  await expect.poll(() => unreadOf(me!.id)).toBe(1);

  await appNav(page).getByRole("link", { name: /^Alerts/ }).click();
  await expect(page).toHaveURL(/\/en\/app\/notifications$/);
  await page.getByRole("button", { name: "Mark all read" }).filter({ visible: true }).click();
  await expect(badge(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark all read" }).filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('[data-testid="notification"][data-unread="true"]').filter({ visible: true })).toHaveCount(0);
  expect(await unreadOf(me!.id)).toBe(0);
});

test("partner: an Alerts tab with the badge; empty, then a notification opens its page", async ({ page }) => {
  const mechanicId = await approvedPartner(page);
  await page.goto("/en/partner");
  await appNav(page).getByRole("link", { name: "Alerts" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/notifications$/);
  await expect(page.getByText("New jobs and changes to your jobs will show up here.")).toBeVisible();

  await queryDb(
    `INSERT INTO notifications (id, user_id, type, title_key, body_key, params, push_status, created_at)
     VALUES (UUID(), ?, 'set_offline', 'notifications.set_offline.title', 'notifications.set_offline.body', '{}', 'skipped', UTC_TIMESTAMP(3))`,
    [mechanicId],
  );
  await page.reload();
  await expect(badge(page)).toHaveText("1");
  await expect(items(page)).toHaveCount(1);
  await expect(items(page)).toContainText("You were set offline");

  await items(page).click();
  await expect(page).toHaveURL(/\/en\/partner$/);
  await expect(badge(page)).toHaveCount(0);
  await expect.poll(() => unreadOf(mechanicId)).toBe(0);
});
