import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";

/*
 * AC-T01 (ADR-021, 09 §2) "done when": an ops agent for Begusarai can't see Patna bookings, edit
 * prices or open Staff; a content editor sees only the Website and Communication menus.
 */

test.skip(({ isMobile }) => isMobile, "the desktop sidebar; run once");

/** A signed-up staff member (name + consent done) with this role and cities. */
async function staffMember(role: string, cities: string[], name: string): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, name, `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, name]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, role, JSON.stringify(cities)]);
  return phone;
}

const menu = (page: Page) => page.getByRole("complementary").getByTestId("admin-nav").getByRole("listitem");

async function codeOf(id: string) {
  const [row] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  return row!.code;
}

test("an ops agent for Begusarai: Begusarai bookings only, no prices, settings or staff", async ({ page, browser }) => {
  test.slow(); // two bookings by fresh customers first
  const begusarai = await seedBooking(browser);
  const patna = await seedBooking(browser);
  await queryDb("UPDATE bookings SET address_snapshot = JSON_SET(address_snapshot, '$.city', 'Patna') WHERE id = ?", [patna.id]);
  const [begusaraiCode, patnaCode] = [await codeOf(begusarai.id), await codeOf(patna.id)];

  await loginWithTestOtp(page, await staffMember("ops_agent", ["Begusarai"], "Desk Agent"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(menu(page)).toHaveText(["Dashboard", "Bookings", /^Dispatch/, "Live map", "Partners", "Quality", /^Customers/, /^Complaints/, /^Leads/]);

  // The bookings list: the Begusarai booking is there, the Patna one is not, even by its code.
  await page.goto(`/en/admin/bookings?q=${begusaraiCode}`);
  const row = page.getByTestId("admin-bookings").locator("tbody tr");
  await expect(row).toHaveCount(1);
  // The phone is masked for the desk; "Show number" reveals it (logged). No export (AC-T02).
  await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(0);
  await row.getByRole("button", { name: /^Show number/ }).click();
  await expect(row.getByRole("link", { name: `+91${begusarai.phone}` })).toBeVisible();
  await page.goto(`/en/admin/bookings?q=${patnaCode}`);
  await expect(page.getByTestId("admin-bookings").locator("tbody tr")).toHaveCount(0);
  // Streamed pages answer 200 and then render not-found, as elsewhere in the e2e.
  await page.goto(`/en/admin/bookings/${patna.id}`);
  await expect(page.getByRole("heading", { name: /Page not found/ })).toBeVisible();

  // Prices, settings and stores: back to the dashboard with a note.
  for (const path of ["/en/admin/services", "/en/admin/settings", "/en/admin/stores"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/en\/admin\?denied=1$/);
    await expect(page.getByTestId("access-denied")).toHaveText("You don't have access to that page.");
  }
});

test("a content editor sees only Dashboard, Website and Communication", async ({ page }) => {
  await loginWithTestOtp(page, await staffMember("content_editor", [], "Content Editor"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(menu(page)).toHaveText(["Dashboard", /^Website/, /^Communication/]);
  await expect(page.getByTestId("content-card")).toBeVisible(); // their dashboard widget (AC-T03)
  await expect(page.getByTestId("sms-usage")).toHaveCount(0);

  await page.goto("/en/admin/bookings");
  await expect(page).toHaveURL(/\/en\/admin\?denied=1$/);
});

test("an admin without an active staff role sees No access", async ({ page }) => {
  const phone = await staffMember("super_admin", [], "Former Staff");
  await queryDb("UPDATE staff_members SET is_active = 0 WHERE user_id = (SELECT id FROM profiles WHERE phone = ?)", [`+91${phone}`]);
  await loginWithTestOtp(page, phone);
  await expect(page).toHaveURL(/\/en\/admin\/no-access$/);
  await expect(page.getByRole("heading", { name: "No access" })).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
});
