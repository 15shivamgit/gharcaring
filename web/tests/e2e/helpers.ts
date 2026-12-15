import { expect, type Browser, type Page } from "@playwright/test";
import mysql from "mysql2/promise";

/** OTP accepted by the e2e server for +9199999XXXXX numbers (playwright.config.ts). */
export const TEST_OTP = "123456";

/** Random 10-digit number in the e2e-only range 99999XXXXX, avoiding the demo users (999990000x). */
export function randomTestNumber(): string {
  return `99999${String(100 + Math.floor(Math.random() * 99_900)).padStart(5, "0")}`;
}

/** Logs in through the real UI; stops right after the OTP is accepted. */
export async function loginWithTestOtp(page: Page, tenDigits: string, next?: string) {
  await page.goto(`/en/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(tenDigits);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await expect(page).toHaveURL(/\/en\/login\/verify/);
  await page.getByLabel("6-digit OTP").fill(TEST_OTP);
  await expect(page).not.toHaveURL(/\/en\/login\/(verify|continue)/);
}

/** Fills the profile step (name + consent). */
/** The sign-up step's privacy checkbox (the optional message choices are checkboxes too, P8-T01). */
export const PRIVACY_CONSENT = /^I agree that GharCare/;

export async function completeProfile(page: Page, name = "Test User") {
  await page.getByLabel("Full name").fill(name);
  await page.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
  await page.getByRole("button", { name: "Continue" }).click();
}

/**
 * Visible form field by its exact label. Next keeps recently visited pages mounted but hidden
 * (back/forward state), so an earlier form with the same label can still be in the DOM.
 */
export function field(page: Page, label: string) {
  return page.getByLabel(label, { exact: true }).filter({ visible: true });
}

/** Direct DB access for e2e checks (the test MySQL from .env.local or CI). */
export async function queryDb<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");
  const db = await mysql.createConnection(process.env.DATABASE_URL!);
  try {
    const [rows] = await db.query(sql, params);
    return rows as T[];
  } finally {
    await db.end();
  }
}

/**
 * A test number no profile has yet. A long-lived local database fills up with earlier runs' users
 * (over a thousand), and signing in as one of them skips the role choice; CI starts empty.
 */
export async function unusedTestNumber(): Promise<string> {
  for (;;) {
    const phone = randomTestNumber();
    if ((await queryDb("SELECT 1 FROM profiles WHERE phone = ?", [`+91${phone}`])).length === 0) return phone;
  }
}

export async function bookingsOf(phone: string) {
  return queryDb<{ id: string; code: string; status: string; cancel_reason: string | null; cancellation_fee_paise: number }>(
    "SELECT b.id, b.code, b.status, b.cancel_reason, b.cancellation_fee_paise FROM bookings b JOIN profiles p ON p.id = b.customer_id WHERE p.phone = ? ORDER BY b.id",
    [`+91${phone}`],
  );
}

/** New customer with one saved (default) address — i.e. a "returning customer". */
export async function customerWithAddress(page: Page): Promise<string> {
  const phone = await unusedTestNumber();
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

const openSlot = (page: Page) => page.locator('label:has(input[name="timeSlot"]:not([disabled]))').first();

/** Books AC Repair through the wizard; returns the booking id from the detail URL. */
export async function bookAc(page: Page): Promise<string> {
  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await expect(page.getByRole("radio", { name: /Ward 12/ })).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/slot$/);
  await openSlot(page).click();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  return page.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
}

/**
 * Books an AC repair as a fresh customer in a separate browser context, so a staff test never
 * depends on what other tests (or the order they run in) left behind. CI starts with an empty DB.
 * `cancelled: true` then marks it cancelled directly in MySQL.
 */
export async function seedBooking(browser: Browser, { cancelled = false } = {}): Promise<{ id: string; phone: string }> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const phone = await customerWithAddress(page);
    const id = await bookAc(page);
    if (cancelled) {
      await queryDb("UPDATE bookings SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
    }
    return { id, phone };
  } finally {
    await context.close();
  }
}

/** A new technician's first partner screen is the language picker (FR-M-17, P3-T12): pick one. */
export async function pickPartnerLanguage(page: Page, locale: "en" | "hi" = "en") {
  await expect(page).toHaveURL(/\/partner\/language$/);
  await page.getByTestId(`language-${locale}`).click();
}

/** A partner approved directly in MySQL (P3-T05 has its own test); returns their user id. */
export async function approvedPartner(page: Page, name = "Raju Sharma"): Promise<string> {
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, name);
  await pickPartnerLanguage(page);
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  await queryDb(
    "UPDATE mechanics SET status = 'approved', submitted_at = NOW(3), reviewed_at = NOW(3), base_city = 'Begusarai' WHERE id = ?",
    [row!.id],
  );
  return row!.id;
}
