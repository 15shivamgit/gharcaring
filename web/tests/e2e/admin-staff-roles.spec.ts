import { expect, test, type Page } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking, staffMember } from "./helpers";

/*
 * AC-T01 (ADR-021, 09 §2) "done when": an ops agent for Begusarai can't see Patna bookings, edit
 * prices or open Staff; a content editor sees only the Website, Communication and Reports menus.
 * AC-T17 (09 §6.8): one test per staff role — the menus it sees and a page it may not open.
 */

test.skip(({ isMobile }) => isMobile, "the desktop sidebar; run once");

const menu = (page: Page) => page.getByRole("complementary").getByTestId("admin-nav").getByRole("listitem");

/** A page this role may not open sends it back to the dashboard with a note. */
async function denied(page: Page, path: string) {
  await page.goto(path);
  await expect(page).toHaveURL(/\/en\/admin\?denied=1$/);
  await expect(page.getByTestId("access-denied")).toHaveText("You don't have access to that page.");
}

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
  await expect(menu(page)).toHaveText(["Dashboard", "Bookings", /^Dispatch/, "Live map", /^Warranty re-visits/, "Partners", "Quality", /^Customers/, /^Complaints/, /^Leads/, "Reports"]);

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

  // Prices, settings, stores and staff: back to the dashboard with a note.
  for (const path of ["/en/admin/services", "/en/admin/settings", "/en/admin/stores", "/en/admin/staff"]) await denied(page, path);
});

test("a content editor sees only Dashboard, Website, Communication and Reports", async ({ page }) => {
  await loginWithTestOtp(page, await staffMember("content_editor", [], "Content Editor"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(menu(page)).toHaveText(["Dashboard", /^Website/, /^Communication/, "Reports"]);
  await expect(page.getByTestId("content-card")).toBeVisible(); // their dashboard widget (AC-T03)
  await expect(page.getByTestId("sms-usage")).toHaveCount(0);

  await denied(page, "/en/admin/bookings");
});

test("an admin without an active staff role sees No access", async ({ page }) => {
  const phone = await staffMember("super_admin", [], "Former Staff");
  await queryDb("UPDATE staff_members SET is_active = 0 WHERE user_id = (SELECT id FROM profiles WHERE phone = ?)", [`+91${phone}`]);
  await loginWithTestOtp(page, phone);
  await expect(page).toHaveURL(/\/en\/admin\/no-access$/);
  await expect(page.getByRole("heading", { name: "No access" })).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
});

test("a super admin sees every menu; their own access can't be changed from the staff page", async ({ page }) => {
  await loginWithTestOtp(page, await staffMember("super_admin", [], "Second Owner"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(menu(page)).toHaveText([
    "Dashboard",
    "Bookings",
    /^Dispatch/,
    "Live map",
    /^Warranty re-visits/,
    "Partners",
    "Quality",
    /^Customers/,
    /^Complaints/,
    /^Leads/,
    "Subscribers",
    "Payments",
    "Payouts",
    "Services",
    "Coupons",
    "Plans",
    "Stores",
    "Service areas",
    /^Website/,
    /^Communication/,
    "Reports",
    "Staff & roles",
    "Settings",
    "Audit log",
    "Privacy requests",
    "Integrations health",
  ]);
  const [me] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE full_name = 'Second Owner' ORDER BY created_at DESC LIMIT 1");
  await page.goto(`/en/admin/staff/${me!.id}`);
  await expect(page.getByTestId("staff-self")).toHaveText("This is you. Another super admin can change your access.");
  await expect(page.getByRole("button", { name: "Deactivate" })).toHaveCount(0);
});

test("an ops manager for Begusarai: operations, money read-only, no staff, settings or payouts", async ({ page }) => {
  await loginWithTestOtp(page, await staffMember("ops_manager", ["Begusarai"], "City Head"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(menu(page)).toHaveText([
    "Dashboard",
    "Bookings",
    /^Dispatch/,
    "Live map",
    /^Warranty re-visits/,
    "Partners",
    "Quality",
    /^Customers/,
    /^Complaints/,
    /^Leads/,
    "Subscribers",
    "Payments",
    "Services",
    "Coupons",
    "Plans",
    "Stores",
    "Service areas",
    /^Communication/,
    "Reports",
    "Audit log",
  ]);
  for (const path of ["/en/admin/staff", "/en/admin/settings", "/en/admin/payouts"]) await denied(page, path);
});

test("a field agent sees Partners and Quality only; bookings and customers are closed", async ({ page }) => {
  await loginWithTestOtp(page, await staffMember("field_agent", ["Begusarai"], "Field Agent"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(menu(page)).toHaveText(["Dashboard", "Partners", "Quality"]);
  for (const path of ["/en/admin/bookings", "/en/admin/customers"]) await denied(page, path);
});

test("finance sees bookings, partners, customers and money; no dispatch, prices or website", async ({ page }) => {
  await loginWithTestOtp(page, await staffMember("finance", [], "Accounts"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(menu(page)).toHaveText(["Dashboard", "Bookings", /^Warranty re-visits/, "Partners", "Quality", /^Customers/, "Payments", "Payouts", "Reports"]);
  for (const path of ["/en/admin/dispatch", "/en/admin/services", "/en/admin/website"]) await denied(page, path);
});
