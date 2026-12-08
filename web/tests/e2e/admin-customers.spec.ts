import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";

/*
 * AC-T05 (09 §6.2) "done when": staff find a customer, tag them, write a note and block them; the
 * blocked customer's Book page explains it; an ops agent sees the number only after "Show number".
 */

test.skip(({ isMobile }) => isMobile, "the desktop admin console; run once");

const DEMO_ADMIN = "9999900001";

async function customerIdOf(phone: string) {
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  return row!.id;
}

test("owner: find, tag, note, start a phone booking, block → the customer can't book", async ({ page, browser }) => {
  test.slow(); // a booking by a fresh customer first
  const { phone } = await seedBooking(browser);
  const id = await customerIdOf(phone);

  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);

  // The list: search by the last 4 digits; the owner sees full numbers.
  await page.goto(`/en/admin/customers?q=${phone.slice(-4)}`);
  const row = page.getByTestId("admin-customers").locator("tbody tr").filter({ hasText: `+91${phone}` });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Ravi Kumar");
  await expect(row).toContainText("Active");
  await row.getByRole("link", { name: /Ravi Kumar/ }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/customers/${id}$`));
  await expect(page.getByTestId("customer-overview")).toContainText("Bookings1");

  // Tags: a built-in suggestion and a custom one.
  const tags = page.getByTestId("customer-tags");
  await tags.getByRole("button", { name: "+ VIP" }).click();
  await expect(tags.getByRole("status")).toHaveText("Tags saved.");
  await tags.getByRole("textbox", { name: "New tag" }).fill("Bulk Order");
  await tags.getByRole("button", { name: "Add", exact: true }).click();
  await expect(tags.getByRole("listitem")).toHaveText(["VIP", "bulk-order"]);

  // Notes tab: a note with its author.
  await page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Notes" }).click();
  await expect(page).toHaveURL(/\?tab=notes$/);
  await page.getByLabel("Add an internal note").fill("Prefers evening visits");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Note saved." })).toBeVisible();
  await expect(page.getByTestId("customer-notes").getByRole("listitem").first()).toContainText("Prefers evening visits");

  // "New phone booking" opens the form with their number.
  await page.getByRole("link", { name: "New phone booking" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/bookings/new\\?customer=${id}$`));
  await expect(page.getByLabel("Customer's mobile number").filter({ visible: true })).toHaveValue(phone);

  // Block, with a reason.
  await page.goto(`/en/admin/customers/${id}`);
  await page.getByRole("button", { name: "Block customer" }).click();
  const dialog = page.getByRole("dialog", { name: "Block this customer?" });
  await dialog.getByLabel("Reason (required)").fill("Abusive to technicians");
  await dialog.getByRole("button", { name: "Block", exact: true }).click();
  await expect(page.getByTestId("customer-status")).toHaveText("Blocked");
  await expect(page.getByTestId("customer-blocked")).toContainText("Reason: Abusive to technicians");
  await expect(page.getByRole("link", { name: "New phone booking" })).toHaveCount(0);
  await page.goto(`/en/admin/customers?q=${phone.slice(-4)}&status=blocked`);
  await expect(page.getByTestId("admin-customers").locator("tbody tr").filter({ hasText: `+91${phone}` })).toContainText("Blocked");

  // The customer's Book page says so instead of the wizard.
  const context = await browser.newContext();
  try {
    const customer = await context.newPage();
    await loginWithTestOtp(customer, phone);
    await expect(customer).toHaveURL(/\/en\/app$/);
    await customer.goto("/en/app/book/ac-repair");
    await expect(customer.getByTestId("booking-blocked")).toContainText("You can't book right now");
    await expect(customer.getByRole("button", { name: "Continue" })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("an ops agent: masked number until Show; can note but not block", async ({ page, browser }) => {
  test.slow();
  const { phone } = await seedBooking(browser);
  const id = await customerIdOf(phone);
  const staffPhone = await unusedTestNumber();
  const staffId = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, 'Desk Agent', ?, ?, 1)", [staffId, `${staffPhone}@test.gharcare.invalid`, `+91${staffPhone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', 'Desk Agent', '2026-12-01', UTC_TIMESTAMP(3))", [staffId, `+91${staffPhone}`]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'ops_agent', '[\"Begusarai\"]')", [staffId]);

  await loginWithTestOtp(page, staffPhone);
  await expect(page).toHaveURL(/\/en\/admin$/);
  // By the full number: another test customer may share the last 4 digits.
  await page.goto(`/en/admin/customers?q=${phone}`);
  const row = page.getByTestId("admin-customers").locator("tbody tr").filter({ hasText: phone.slice(-3) });
  await expect(row).toHaveCount(1);
  await expect(row).not.toContainText(`+91${phone}`);
  await row.getByRole("button", { name: /^Show number/ }).click();
  await expect(row.getByRole("link", { name: `+91${phone}` })).toBeVisible();
  const [audit] = await queryDb<{ n: number }>("SELECT COUNT(*) AS n FROM admin_audit_log WHERE admin_id = ? AND action = 'pii.reveal' AND target_id = ?", [staffId, id]);
  expect(Number(audit!.n)).toBe(1);

  await page.goto(`/en/admin/customers/${id}`);
  await expect(page.getByTestId("customer-tags").getByRole("textbox", { name: "New tag" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Block customer" })).toHaveCount(0);
});
