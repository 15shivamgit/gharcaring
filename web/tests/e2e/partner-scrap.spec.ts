import { expect, test, type Browser, type Page } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P8-T18 (06 §16): a scrap pickup — the partner weighs, the customer accepts the offer on their
 * booking, the partner pays and confirms, and the customer sees the pickup slip. The booking is
 * turned into a scrap pickup at `inspecting` in MySQL (the seeded scrap category is switched off,
 * so the wizard can't book it; the earlier steps are the repair ones, tested elsewhere).
 */

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

async function weighingJob(page: Page, browser: Browser) {
  const mechanicId = await approvedPartner(page);
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    `UPDATE bookings SET mechanic_id = ?, status = 'inspecting', service_kind = 'scrap', inspection_fee_paise = 0, total_due_paise = 0,
       category_id = (SELECT id FROM service_categories WHERE slug = 'scrap-pickup'),
       assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?`,
    [mechanicId, id],
  );
  return { id, phone };
}

test("partner weighs, the customer accepts, the partner pays; the customer sees the slip", async ({ page, browser }) => {
  test.slow();
  const { id, phone } = await weighingJob(page, browser);

  await page.goto(`/en/partner/jobs/${id}`);
  await expect(page.getByTestId("job-status")).toHaveText("Weighing");
  await page.getByTestId("job-action").click();
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}/weigh$`));
  await expect(page.getByRole("heading", { level: 1, name: "Weigh scrap" })).toBeVisible();

  // Nothing entered: Send says so. Then 12.5 kg of newspaper (₹14/kg) + 1 battery (₹600).
  await page.getByTestId("weigh-send").click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter at least one weight." })).toBeVisible();
  await page.getByLabel("Newspaper — kg").fill("12.5");
  await page.getByLabel("Inverter battery — pieces").fill("1");
  await expect(page.getByTestId("weigh-total")).toHaveText("₹775");
  await page.getByTestId("weigh-send").click();

  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}$`));
  await expect(page.getByTestId("job-status")).toHaveText("Offer sent");
  await expect(page.getByTestId("scrap-total")).toHaveText("₹775");

  const context = await browser.newContext();
  try {
    const c = await context.newPage();
    await loginWithTestOtp(c, phone, `/en/app/bookings/${id}`);
    await expect(c).toHaveURL(new RegExp(`/en/app/bookings/${id}$`));
    const offer = c.getByTestId("scrap-offer");
    await expect(offer.getByTestId("scrap-line")).toHaveCount(2);
    await expect(offer.getByTestId("scrap-total")).toHaveText("₹775");
    await c.getByRole("button", { name: "Accept & get paid" }).click();
    await expect(c.getByTestId("scrap-status")).toHaveText("Accepted");

    // The partner's page follows; pay by UPI and confirm.
    await page.reload();
    await page.getByTestId("job-action").click();
    const sheet = page.getByRole("dialog", { name: "Pay the customer" });
    await sheet.getByText("UPI", { exact: true }).click(); // the radio itself is visually hidden
    await expect(sheet.getByRole("radio", { name: "UPI" })).toBeChecked();
    await page.getByTestId("scrap-paid").click();
    await expect(page.getByTestId("job-status")).toHaveText("Completed");

    await c.reload();
    await expect(c.getByTestId("scrap-slip")).toBeVisible();
    await expect(c.getByTestId("scrap-status")).toHaveText("Paid");
  } finally {
    await context.close();
  }

  const [ledger] = await queryDb<{ amount_paise: number; entry_type: string }>(
    "SELECT amount_paise, entry_type FROM mechanic_ledger WHERE booking_id = ?",
    [id],
  );
  expect(ledger).toEqual({ amount_paise: -8500, entry_type: "scrap_margin" });
});
