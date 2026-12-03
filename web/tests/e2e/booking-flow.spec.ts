import { expect, test, type Page } from "@playwright/test";
import mysql from "mysql2/promise";
import { completeProfile, field, loginWithTestOtp, randomTestNumber } from "./helpers";

/*
 * P2-T06: the whole wizard — a returning customer with a saved address books in under 60 s,
 * photos are uploaded with the booking, and a double tap on Confirm makes only one booking.
 */

async function bookingsOf(phone: string) {
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");
  const db = await mysql.createConnection(process.env.DATABASE_URL!);
  try {
    const [rows] = await db.query(
      "SELECT b.code, b.status FROM bookings b JOIN profiles p ON p.id = b.customer_id WHERE p.phone = ?",
      [`+91${phone}`],
    );
    return rows as { code: string; status: string }[];
  } finally {
    await db.end();
  }
}

/** New customer with one saved (default) address — i.e. a "returning customer". */
async function customerWithAddress(page: Page): Promise<string> {
  const phone = randomTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Ravi Kumar");
  await expect(page).toHaveURL(/\/en\/app$/);
  await page.goto("/en/app/addresses/new");
  await field(page, "House / flat no., building, street").fill("Ward 12, Near Durga Mandir");
  await field(page, "Area / locality").fill("Vishnupur");
  await field(page, "PIN code").fill("851101");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/en\/app\/addresses$/);
  return phone;
}

async function smallPhoto(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#4a7bb7";
    ctx.fillRect(0, 0, 640, 480);
    ctx.fillStyle = "#f28c20";
    ctx.fillRect(100, 100, 300, 200);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  return Buffer.from(base64, "base64");
}

const openSlot = (page: Page) => page.locator('label:has(input[name="timeSlot"]:not([disabled]))').first();

test("returning customer books in under 60 s, with a photo", async ({ page }) => {
  test.slow();
  const phone = await customerWithAddress(page);
  const photo = await smallPhoto(page);

  const started = Date.now();
  await page.goto("/en/app");
  await page.getByTestId("service-grid").getByRole("link", { name: /AC Repair/ }).click();

  // Step 1
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "ac.png", mimeType: "image/png", buffer: photo });
  await expect(page.getByTestId("problem-photo")).toHaveCount(1);
  await page.getByRole("button", { name: "Continue" }).click();

  // Step 2: the saved address is already selected.
  await expect(page).toHaveURL(/\/book\/ac-repair\/address$/);
  await expect(page.getByRole("radio", { name: /Ward 12, Near Durga Mandir/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();

  // Step 3
  await expect(page).toHaveURL(/\/book\/ac-repair\/slot$/);
  await expect(page.getByRole("progressbar", { name: "Step 3/3" })).toBeVisible();
  await openSlot(page).click();
  const summary = page.getByTestId("booking-summary");
  await expect(summary).toContainText("AC Repair");
  await expect(summary).toContainText("Not cooling");
  await expect(summary).toContainText("Ward 12, Near Durga Mandir");
  await expect(page.getByRole("region", { name: "Summary" })).toContainText("₹199");
  await page.getByRole("button", { name: "Confirm booking" }).filter({ visible: true }).click();

  // Booking detail with the success message.
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  await expect(page.getByRole("status").filter({ hasText: "Booking confirmed!" })).toBeVisible();
  const elapsed = Date.now() - started;
  expect(elapsed, `booking took ${elapsed} ms`).toBeLessThan(60_000);

  await expect(page.getByText(/GC\d{4}-\d{5}/)).toBeVisible();
  await expect(page.getByText("Pending", { exact: true })).toBeVisible();
  const uploaded = page.getByTestId("booking-photo");
  await expect(uploaded).toHaveCount(1);
  await expect.poll(() => uploaded.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  expect(await bookingsOf(phone)).toHaveLength(1);

  // The draft is cleared: a new booking starts empty.
  await page.goto("/en/app/book/ac-repair");
  await expect(page.getByRole("button", { name: "Not cooling", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("problem-photo")).toHaveCount(0);

  // Home shows the open booking.
  await page.goto("/en/app");
  await expect(page.getByTestId("active-booking")).toContainText("AC Repair");
});

test("double-tapping Confirm creates only one booking", async ({ page }) => {
  test.slow();
  const phone = await customerWithAddress(page);
  await page.goto("/en/app/book/fridge-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await expect(page.getByRole("radio", { name: /Ward 12/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/slot$/);
  await openSlot(page).click();
  await page.getByRole("button", { name: "Confirm booking" }).filter({ visible: true }).dblclick();
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  expect(await bookingsOf(phone)).toHaveLength(1);
});

test("steps 2 and 3 send you back when an earlier step is missing", async ({ page }) => {
  await customerWithAddress(page);
  await page.goto("/en/app/book/ro-service/slot");
  await expect(page.getByText("Please finish the earlier step first.")).toBeVisible();
  await page.getByRole("link", { name: "Back" }).last().click();
  await expect(page).toHaveURL(/\/en\/app\/book\/ro-service$/);
});
