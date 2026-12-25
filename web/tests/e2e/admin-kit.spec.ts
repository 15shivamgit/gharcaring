import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * AC-T02 (09 §5) "done when": the bookings list runs on the admin kit, and Ctrl+K finds a booking by
 * its code and a customer by the last 4 digits of their phone. Also the chips, column chooser,
 * header sort, saved views, CSV export and shortcuts on the same list.
 */

test.skip(({ isMobile }) => isMobile, "keyboard shortcuts and the desktop table; run once");

const DEMO_ADMIN = "9999900001";

/** The header's search has hydrated, so Ctrl+K and the shortcuts are listening. */
const shortcutsReady = (page: Page) => expect(page.getByTestId("palette-open")).toHaveAttribute("data-ready", "true");

test("Ctrl+K finds a booking by code and a customer by the last 4 phone digits", async ({ page, browser }) => {
  test.slow(); // a booking by a fresh customer first
  const booking = await seedBooking(browser);
  const [row] = await queryDb<{ code: string; customer_id: string }>("SELECT code, customer_id FROM bookings WHERE id = ?", [booking.id]);
  const { code, customer_id } = row!;

  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await shortcutsReady(page);

  // A booking by its code → Enter opens it.
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search the console" });
  await expect(palette).toBeVisible();
  await palette.getByRole("combobox").fill(code);
  await expect(palette.getByRole("option", { name: new RegExp(code) })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/en/admin/bookings/${booking.id}$`));
  await expect(page.getByRole("heading", { name: code })).toBeVisible();

  // A customer by the last 4 digits → their profile (AC-T05).
  await page.getByTestId("palette-open").click();
  await palette.getByRole("combobox").fill(booking.phone.slice(-4));
  const customer = palette.getByRole("group", { name: "Customers" }).getByRole("option", { name: new RegExp(`Ravi Kumar.*${booking.phone.slice(-4)}`) }).first();
  await customer.click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/customers/${customer_id}$`));
  // The owner sees the full number (no "Show").
  await expect(page.getByRole("link", { name: `+91${booking.phone}` })).toBeVisible();
  // Their bookings tab, then the bookings list filtered to them.
  await page.getByRole("navigation", { name: "Customer sections" }).getByRole("link", { name: "Bookings" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/customers/${customer_id}\\?tab=bookings$`));
  await expect(page.getByTestId("customer-bookings").getByRole("link", { name: code })).toBeVisible();
  await page.getByRole("link", { name: "Open all 1 in the bookings list" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/bookings\\?customer=${customer_id}$`));
  const rows = page.getByTestId("admin-bookings").filter({ visible: true }).locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole("link", { name: code })).toBeVisible();
  await expect(page.getByTestId("filter-chips").filter({ visible: true })).toContainText("Customer: Ravi Kumar");
});

test("the kit on the bookings list: chips, columns, sort, saved view, export, shortcuts", async ({ page }) => {
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await shortcutsReady(page);

  // g b → the bookings list; filter by status → a chip that removes itself.
  await page.keyboard.press("g");
  await page.keyboard.press("b");
  await expect(page).toHaveURL(/\/en\/admin\/bookings$/);
  // After a client-side move the old page stays mounted, hidden (cacheComponents): visible only.
  await page.getByRole("combobox", { name: "Status", exact: true }).filter({ visible: true }).selectOption("pending");
  await page.getByRole("button", { name: "Apply" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/status=pending/);
  const chips = page.getByTestId("filter-chips");
  await expect(chips).toContainText("Status: Pending");

  // Sort by amount from the header; the filter stays.
  await page.getByRole("columnheader", { name: /Amount/ }).getByRole("link").click();
  await expect(page).toHaveURL(/status=pending&sort=amount&dir=desc/);
  await expect(page.getByRole("columnheader", { name: /Amount/ })).toHaveAttribute("aria-sort", "descending");

  // Hide the Source column; it stays hidden after a reload.
  await page.getByText("Columns", { exact: true }).click();
  await page.getByRole("checkbox", { name: "Source" }).uncheck();
  await expect(page.getByRole("columnheader", { name: "Source" })).toBeHidden();
  await page.reload();
  await expect(page.getByRole("columnheader", { name: "Source" })).toBeHidden();
  await expect(page.getByRole("columnheader", { name: "Technician" })).toBeVisible();

  // Save the view; it opens the same filters.
  await page.getByText("Saved views", { exact: true }).click();
  await page.getByLabel("View name").fill("Pending by amount");
  await page.getByRole("button", { name: "Save this view" }).click();
  await expect(page.getByTestId("saved-views").getByRole("link", { name: "Pending by amount" })).toHaveAttribute(
    "href",
    "/en/admin/bookings?status=pending&sort=amount&dir=desc",
  );

  // Export: a CSV of the filtered rows.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^gharcare-bookings-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await file.path())!, "utf8");
  expect(csv.replace(/^﻿/, "").split("\r\n")[0]).toBe("code,created_ist,scheduled_date,time_slot,status,service,city,customer_name,customer_phone,technician,source,amount_inr,plan_receipt");
  expect(csv).not.toMatch(/,(assigned|cancelled|completed),/);
  await expect(page.getByRole("status").filter({ hasText: /exported/ })).toBeVisible();

  // Remove the chip; "/" focuses the page's search box; "?" lists the shortcuts.
  await chips.getByRole("link", { name: "Remove filter: Status: Pending" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/bookings\?sort=amount&dir=desc$/);
  const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shortcutsReady(page);
  await blur();
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "Search" })).toBeFocused();
  await blur();
  await page.keyboard.press("?");
  await expect(page.getByTestId("shortcut-list")).toBeVisible();
});
