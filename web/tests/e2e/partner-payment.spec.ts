import { expect, test, type Browser, type Page } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P3-T10: the partner collects the money on the job page — Complete job after the repair, Record
 * payment for the fee after a rejected estimate — and the customer then sees the receipt. Job
 * states and the company UPI ID are set in MySQL (the earlier steps have their own specs).
 * P7-T04: each payment also writes the partner's ledger entries.
 */

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");
// Both tests share the company UPI ID setting: one after the other, never at the same time.
test.describe.configure({ mode: "default" });

const COMPANY_UPI = "gharcare.e2e@okaxis";
const setCompanyUpi = (value: string | null) =>
  value === null
    ? queryDb("DELETE FROM app_settings WHERE `key` = 'company_upi_id'")
    : queryDb("INSERT INTO app_settings (`key`, value) VALUES ('company_upi_id', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)", [JSON.stringify(value)]);

test.afterEach(() => setCompanyUpi(null));

async function jobAt(page: Page, browser: Browser, set: string) {
  const mechanicId = await approvedPartner(page);
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    `UPDATE bookings SET mechanic_id = ?, assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3), ${set} WHERE id = ?`,
    [mechanicId, id],
  );
  return { id, phone, mechanicId };
}

async function customerOn(browser: Browser, phone: string, id: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, phone, `/en/app/bookings/${id}`);
  await expect(page).toHaveURL(new RegExp(`/en/app/bookings/${id}$`));
  return { context, page };
}

/**
 * The booking's ledger entries (P7-T04) next to what they should be for `total`. The commission
 * percent is read from the entry's note: admin-settings.spec may change the setting meanwhile.
 */
async function ledgerOf(bookingId: string, total: number, kept: boolean) {
  const rows = await queryDb<{ entry_type: string; amount_paise: number; note: string | null }>(
    "SELECT entry_type, amount_paise, note FROM mechanic_ledger WHERE booking_id = ? ORDER BY entry_type",
    [bookingId],
  );
  const percent = Number(rows.find((r) => r.entry_type === "commission")?.note?.replace("%", "") ?? 0);
  const expected = [
    { entry_type: "job_earning", amount_paise: total },
    ...(percent > 0 ? [{ entry_type: "commission", amount_paise: -Math.round((total * percent) / 100) }] : []),
    ...(kept ? [{ entry_type: "collected", amount_paise: -total }] : []),
  ];
  return { actual: rows.map(({ entry_type, amount_paise }) => ({ entry_type, amount_paise })), expected };
}

const status = (page: Page) => page.getByTestId("job-status");
const confirmButton = (page: Page) => page.getByTestId("collect-confirm");

test("Complete job: UPI to GharCare, a changed total is caught, and the customer gets the receipt", async ({ page, browser }) => {
  test.slow();
  await setCompanyUpi(COMPANY_UPI);
  const { id, phone, mechanicId } = await jobAt(page, browser, "status = 'in_repair', approved_estimate_paise = 390000, total_due_paise = 409900");
  await queryDb("UPDATE mechanics SET upi_id = 'raju.e2e@okaxis' WHERE id = ?", [mechanicId]);

  await page.goto(`/en/partner/jobs/${id}`);
  await expect(status(page)).toHaveText("In repair");
  await page.getByTestId("job-action").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByTestId("collect-amount")).toHaveText("₹4,099");
  // Cash, UPI to GharCare, UPI to you, and Customer pays online (the e2e server has test keys, P7-T02).
  await expect(sheet.getByRole("radio")).toHaveCount(4);
  await expect(sheet).toContainText(`To ${COMPANY_UPI}`);
  await expect(sheet).toContainText("To raju.e2e@okaxis");
  await expect(confirmButton(page)).toBeDisabled(); // nothing chosen yet

  // Staff changed the amount due meanwhile: refused, and the sheet shows the new amount.
  await sheet.getByRole("radio", { name: /^Cash/ }).check();
  await expect(sheet.getByTestId("collect-check")).toHaveText("Count the cash before you confirm.");
  await queryDb("UPDATE bookings SET total_due_paise = 419900 WHERE id = ?", [id]);
  await confirmButton(page).click();
  await expect(sheet.getByRole("alert")).toContainText("doesn't match the total due");
  await expect(sheet.getByTestId("collect-amount")).toHaveText("₹4,199");

  await sheet.getByRole("radio", { name: /^UPI to GharCare/ }).check();
  await expect(sheet.getByTestId("collect-check")).toContainText(`pay ₹4,199 to ${COMPANY_UPI}`);
  await expect(confirmButton(page)).toHaveText("Received ₹4,199");
  await confirmButton(page).click();

  await expect(status(page)).toHaveText("Completed");
  await expect(page.getByTestId("job-status-line")).toHaveText("Job completed. Collected ₹4,199.");
  await expect(page.getByTestId("job-action")).toHaveCount(0);
  const [pay] = await queryDb<{ amount_paise: number; method: string; paid_to: string; status: string; collected_by: string }>(
    "SELECT amount_paise, method, paid_to, status, collected_by FROM payments WHERE booking_id = ?",
    [id],
  );
  expect(pay).toEqual({ amount_paise: 419900, method: "upi_direct", paid_to: "company", status: "captured", collected_by: mechanicId });
  const [b] = await queryDb<{ status: string; payment_status: string }>("SELECT status, payment_status FROM bookings WHERE id = ?", [id]);
  expect(b).toEqual({ status: "completed", payment_status: "paid" });
  // GharCare holds the money: the partner is owed the earning (no `collected` entry).
  const ledger = await ledgerOf(id, 419900, false);
  expect(ledger.actual).toEqual(ledger.expected);

  const customer = await customerOn(browser, phone, id);
  try {
    const receipt = customer.page.getByTestId("payment-receipt");
    await expect(receipt.getByTestId("receipt-amount")).toHaveText("₹4,199");
    await expect(receipt.getByTestId("receipt-method")).toHaveText("Paid by UPI to GharCare");
    await expect(receipt).toContainText("Repair₹3,900");
    await expect(receipt).toContainText("Inspection fee₹199");
    await expect(customer.page.getByTestId("payment-due")).toHaveCount(0);
  } finally {
    await customer.context.close();
  }
});

test("Record payment: the inspection fee in cash after a rejected estimate", async ({ page, browser }) => {
  test.slow();
  const { id, phone } = await jobAt(page, browser, "status = 'completed', completed_at = UTC_TIMESTAMP(3)");

  // Before: the customer can pay what's left online (or pay the technician).
  const before = await customerOn(browser, phone, id);
  try {
    await expect(before.page.getByTestId("pay-online-button")).toHaveText("Pay ₹199 online");
    await expect(before.page.getByTestId("payment-receipt")).toHaveCount(0);
  } finally {
    await before.context.close();
  }

  await page.goto(`/hi/partner/jobs/${id}`);
  await expect(page.getByTestId("job-action")).toHaveText("पेमेंट दर्ज करें");
  await page.goto(`/en/partner/jobs/${id}`);
  await expect(page.getByTestId("job-status-line")).toHaveText("Waiting for ₹199. The customer can pay online in their app, or collect cash / UPI.");
  await page.getByTestId("job-action").filter({ visible: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByTestId("collect-amount")).toHaveText("₹199");
  // No company UPI ID set and none in the partner's profile; online is the customer's to start, not here.
  await expect(sheet.getByRole("radio")).toHaveCount(2);
  await expect(sheet).toContainText("To your own UPI number");
  await sheet.getByRole("radio", { name: /^Cash/ }).check();
  await confirmButton(page).click();

  await expect(page.getByTestId("job-status-line")).toHaveText("Job completed. Collected ₹199.");
  await expect(page.getByTestId("job-action")).toHaveCount(0);
  const [pay] = await queryDb<{ amount_paise: number; method: string; paid_to: string }>(
    "SELECT amount_paise, method, paid_to FROM payments WHERE booking_id = ?",
    [id],
  );
  expect(pay).toEqual({ amount_paise: 19900, method: "cash", paid_to: "mechanic" });
  // The partner kept the cash: it is taken back, leaving the commission they owe.
  const ledger = await ledgerOf(id, 19900, true);
  expect(ledger.actual).toEqual(ledger.expected);

  const after = await customerOn(browser, phone, id);
  try {
    await expect(after.page.getByTestId("receipt-method")).toHaveText("Paid in cash");
    await expect(after.page.getByTestId("receipt-amount")).toHaveText("₹199");
    await expect(after.page.getByTestId("payment-due")).toHaveCount(0);
  } finally {
    await after.context.close();
  }
});
