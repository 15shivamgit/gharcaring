import { expect, test, type Page } from "@playwright/test";
import { bookAc, bookingsOf, customerWithAddress, loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P2-T10: staff bookings — find a booking, assign a seeded technician, note, unassign, cancel.
 * The customer keeps their booking open in another browser and sees each change live (P2-T08).
 */

const DEMO_ADMIN = "9999900001";
const MOHAN = "Mohan Mistri"; // db/seed/demo.ts: approved, AC + fridge skills

async function openAsAdmin(page: Page, code: string) {
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.getByRole("link", { name: "Bookings", exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/bookings$/);
  await page.getByRole("searchbox", { name: "Search" }).fill(code);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(new RegExp(`q=${code}`));
  const rows = page.getByTestId("admin-bookings").locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId("admin-bookings-count")).toHaveText("1–1 of 1");
  await rows.getByRole("link", { name: code }).click();
  await expect(page.getByRole("heading", { name: code })).toBeVisible();
}

test("admin assigns a seeded technician and the customer sees it live; note, unassign, cancel", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "two browsers + polling: run once");
  test.slow();

  // Customer books and keeps the booking open.
  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  const phone = await customerWithAddress(customer);
  const id = await bookAc(customer);
  const code = (await bookingsOf(phone))[0]!.code;
  await expect(customer.getByTestId("booking-status")).toHaveText("Pending");

  // Admin finds it and assigns Mohan.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await openAsAdmin(admin, code);
  await expect(admin.getByTestId("admin-booking-mechanic")).toHaveText("Not assigned yet");
  await admin.getByRole("button", { name: "Assign technician" }).click();
  const picker = admin.getByRole("dialog", { name: "Choose a technician" });
  await picker.getByRole("radio", { name: new RegExp(MOHAN) }).check();
  // Earlier runs may have given Mohan a job in this slot already: then staff must give a reason.
  const override = picker.getByLabel("Reason to assign anyway");
  if (await override.isVisible()) await override.fill("e2e: same slot as an earlier test booking");
  await picker.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Technician assigned." })).toBeVisible();
  await expect(admin.getByTestId("admin-booking-status")).toHaveText("Assigned");
  await expect(admin.getByTestId("admin-booking-mechanic")).toHaveText(MOHAN);
  await expect(admin.getByTestId("admin-timeline").locator('li[data-event="assigned"]')).toContainText(`→ ${MOHAN}`);

  // The customer's open page updates by itself (polling) — no reload.
  await expect(customer.getByTestId("booking-status")).toHaveText("Assigned", { timeout: 15_000 });
  await expect(customer.getByTestId("mechanic-card")).toContainText(MOHAN);
  await expect(customer.getByTestId("start-otp")).toHaveText(/^\d{4}$/);

  // Internal note: staff see it, the customer never does.
  await admin.getByLabel("Internal note (customers never see it)").fill("Called customer, home after 4 PM");
  await admin.getByRole("button", { name: "Save note" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Note saved." })).toBeVisible();
  await expect(admin.getByTestId("admin-timeline").locator('li[data-event="note"]')).toContainText("Called customer, home after 4 PM");

  // Unassign → the customer is back to "finding".
  await admin.getByRole("button", { name: "Unassign" }).click();
  const unassign = admin.getByRole("dialog", { name: "Remove the technician?" });
  await unassign.getByLabel("Reason (optional)").fill("Technician unavailable");
  await unassign.getByRole("button", { name: "Unassign" }).click();
  await expect(admin.getByTestId("admin-booking-status")).toHaveText("Pending");
  await expect(customer.getByTestId("booking-status")).toHaveText("Pending", { timeout: 15_000 });
  await expect(customer.getByTestId("mechanic-finding")).toBeVisible();
  await expect(customer.getByTestId("booking-timeline")).toContainText("Finding another technician");
  await expect(customer.getByText("Called customer")).toHaveCount(0);

  // Cancel needs a reason.
  await admin.getByRole("button", { name: "Cancel booking" }).click();
  const cancel = admin.getByRole("dialog", { name: "Cancel this booking?" });
  await cancel.getByRole("button", { name: "Cancel booking" }).click();
  await expect(cancel).toContainText("Please write a reason.");
  await cancel.getByLabel("Reason (required)").fill("Customer called to cancel");
  await cancel.getByRole("button", { name: "Cancel booking" }).click();
  await expect(admin.getByTestId("admin-booking-status")).toHaveText("Cancelled");
  await expect(admin.getByRole("button", { name: "Assign technician" })).toHaveCount(0);
  await expect(customer.getByTestId("booking-status")).toHaveText("Cancelled", { timeout: 15_000 });

  // Every staff action left an audit row.
  const audit = await queryDb<{ action: string }>("SELECT action FROM admin_audit_log WHERE target_id = ? ORDER BY id", [id]);
  expect(audit.map((r) => r.action)).toEqual(["booking.assign", "booking.note", "booking.unassign", "booking.cancel"]);

  await customerContext.close();
  await adminContext.close();
});

test("customers can't open the staff bookings pages", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.slow();
  await customerWithAddress(page);
  await page.goto("/en/admin/bookings");
  await expect(page).toHaveURL(/\/en\/app$/);
});

test("bookings table filters by status and keeps filters across pages", async ({ page, browser }) => {
  test.slow();
  await seedBooking(browser, { cancelled: true }); // at least one row, whatever ran before
  await loginWithTestOtp(page, DEMO_ADMIN);
  await page.goto("/en/admin/bookings?status=cancelled");
  const statuses = page.getByTestId("admin-bookings").locator("tbody tr td:nth-child(5)");
  await expect(statuses.first()).toBeVisible();
  for (const text of await statuses.allTextContents()) expect(text).toBe("Cancelled");
  const next = page.getByRole("link", { name: "Next →" });
  if (await next.isVisible()) {
    await next.click();
    await expect(page).toHaveURL(/status=cancelled&page=2/);
  }
});
