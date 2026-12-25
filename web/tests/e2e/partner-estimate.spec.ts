import { expect, test, type Browser, type Page } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P3-T09: the partner builds an estimate (rate-card quick picks + a custom line), the customer
 * approves or rejects it on their booking, and the partner's job page follows by polling. The job
 * is put into `inspecting` in MySQL (P3-T08's spec walks the steps before that).
 */

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

async function inspectingJob(page: Page, browser: Browser, status = "inspecting") {
  const mechanicId = await approvedPartner(page);
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, status = ?, assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [mechanicId, status, id],
  );
  return { id, phone };
}

/** The booking's customer, logged in again in their own browser, on the booking detail. */
async function customerOn(browser: Browser, phone: string, id: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, phone, `/en/app/bookings/${id}`);
  await expect(page).toHaveURL(new RegExp(`/en/app/bookings/${id}$`));
  return { context, page };
}

const status = (page: Page) => page.getByTestId("job-status");
const prices = (page: Page) => page.getByTestId("estimate-price");

test("partner sends an estimate with an above-range line; the customer approves it", async ({ page, browser }) => {
  test.slow();
  const { id, phone } = await inspectingJob(page, browser);

  await page.goto(`/en/partner/jobs/${id}`);
  await expect(status(page)).toHaveText("Inspecting");
  await expect(page.getByTestId("job-status-line")).toContainText("then send the estimate");
  await page.getByTestId("job-action").click();
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}/estimate$`));
  await expect(page.getByRole("heading", { level: 1, name: "Send estimate" })).toBeVisible();

  // Nothing added yet: Send says so.
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Add at least one part or labour item." })).toBeVisible();

  // A rate-card pick (cursor lands in its price) above its ₹3,000 max → warning.
  await page.getByTestId("quick-pick").filter({ hasText: "Gas refill (full)" }).click();
  await expect(prices(page).first()).toBeFocused();
  await expect(page.getByTestId("estimate-row").first()).toContainText("usual ₹1,800 – ₹3,000");
  await page.keyboard.type("3500");
  await expect(page.getByTestId("above-warning")).toBeVisible();

  // A custom part: name first, then its price.
  await page.getByTestId("add-custom").click();
  await expect(page.getByLabel("Item name", { exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Give every item a name." })).toBeVisible();
  await page.getByLabel("Item name", { exact: true }).fill("Copper pipe");
  await prices(page).nth(1).fill("400");
  await expect(page.getByTestId("builder-total")).toHaveText("₹3,900");
  await expect(page.getByTestId("builder-with-fee")).toHaveText("₹4,099");
  await page.getByLabel("Note for the customer (optional)").fill("Gas leak at the outdoor unit joint.");
  await page.getByRole("button", { name: "Send to customer" }).click();

  // Back on the job: the estimate and "waiting".
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}$`));
  await expect(status(page)).toHaveText("Estimate sent");
  await expect(page.getByTestId("estimate-status")).toHaveText("Waiting for approval");
  await expect(page.getByTestId("estimate-total-to-pay")).toHaveText("₹4,099");
  await expect(page.getByTestId("job-status-line")).toHaveText("Waiting for the customer to approve the estimate.");
  await expect(page.getByTestId("revise-estimate")).toBeVisible();

  // The customer sees the lines, the tag and the total, and approves.
  const customer = await customerOn(browser, phone, id);
  try {
    const c = customer.page;
    const card = c.getByTestId("estimate-card");
    await expect(card.getByTestId("estimate-line")).toHaveCount(2);
    await expect(card.getByTestId("estimate-line").first()).toContainText("Gas refill (full)");
    await expect(card.getByTestId("estimate-line").first().getByTestId("above-range")).toHaveText("Above usual range");
    await expect(card.getByTestId("estimate-line").nth(1)).toContainText("Copper pipe");
    await expect(card).toContainText("Gas leak at the outdoor unit joint.");
    await expect(card.getByTestId("estimate-total-to-pay")).toHaveText("₹4,099");
    await c.getByRole("button", { name: "Approve & start repair" }).click();
    await expect(c.getByTestId("booking-status")).toHaveText("In repair");
    await expect(card.getByTestId("estimate-status")).toHaveText("Approved");
    await expect(c.getByRole("button", { name: "Approve & start repair" })).toHaveCount(0);
  } finally {
    await customer.context.close();
  }

  // The partner's page notices by polling.
  await expect(status(page)).toHaveText("In repair", { timeout: 25_000 });
  await expect(page.getByTestId("job-status-line")).toHaveText("The customer approved the estimate. Finish the repair.");
  await expect(page.getByTestId("job-total")).toHaveText("₹4,099");

  const [b] = await queryDb<{ status: string; approved_estimate_paise: number; total_due_paise: number; flags: string | string[] }>(
    "SELECT status, approved_estimate_paise, total_due_paise, flags FROM bookings WHERE id = ?",
    [id],
  );
  expect(b).toMatchObject({ status: "in_repair", approved_estimate_paise: 390000, total_due_paise: 409900 });
  expect(typeof b!.flags === "string" ? JSON.parse(b!.flags) : b!.flags).toContain("estimate_out_of_range");
});

test("partner revises a sent estimate; the customer rejects the new one and only the fee is due", async ({ page, browser }) => {
  test.slow();
  const { id, phone } = await inspectingJob(page, browser);

  await page.goto(`/en/partner/jobs/${id}/estimate`);
  await page.getByTestId("add-custom").click();
  await page.getByLabel("Item name", { exact: true }).fill("Repair work");
  await page.locator("label").filter({ has: page.getByRole("radio", { name: "Labour" }) }).click(); // the chip, as a finger taps it
  await expect(page.getByRole("radio", { name: "Labour" })).toBeChecked();
  await prices(page).first().fill("800");
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(status(page)).toHaveText("Estimate sent");

  // Revise: confirm, then the builder starts from the sent lines.
  await page.getByTestId("revise-estimate").click();
  await expect(page.getByRole("dialog")).toContainText("The estimate you sent will be taken back");
  await page.getByRole("button", { name: "Yes, change it" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}/estimate$`));
  await expect(page.getByLabel("Item name", { exact: true })).toHaveValue("Repair work");
  await expect(page.getByRole("radio", { name: "Labour" })).toBeChecked();
  await expect(prices(page).first()).toHaveValue("800");
  await prices(page).first().fill("600");
  await expect(page.getByTestId("builder-with-fee")).toHaveText("₹799");
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByTestId("estimate-total-to-pay")).toHaveText("₹799");

  // The customer sees only the new estimate, and rejects it with a reason.
  const customer = await customerOn(browser, phone, id);
  try {
    const c = customer.page;
    await expect(c.getByTestId("estimate-line")).toHaveCount(1);
    await expect(c.getByTestId("estimate-line")).toContainText("₹600");
    await c.getByRole("button", { name: "Don't repair" }).click();
    const sheet = c.getByRole("dialog");
    await expect(sheet).toContainText("You pay only the ₹199 inspection fee.");
    await sheet.getByLabel("Why? (optional)").fill("Too costly right now");
    await sheet.getByRole("button", { name: "Yes, don't repair" }).click();
    await expect(c.getByTestId("booking-status")).toHaveText("Completed");
    await expect(c.getByTestId("estimate-status")).toHaveText("Not approved");
    await expect(c.getByTestId("estimate-card")).toContainText("Only the ₹199 inspection fee is due.");
  } finally {
    await customer.context.close();
  }

  await expect(status(page)).toHaveText("Completed", { timeout: 25_000 });
  await expect(page.getByTestId("job-status-line")).toHaveText("Waiting for ₹199. The customer can pay online in their app, or collect cash / UPI.");

  const [b] = await queryDb<{ status: string; total_due_paise: number }>("SELECT status, total_due_paise FROM bookings WHERE id = ?", [id]);
  expect(b).toMatchObject({ status: "completed", total_due_paise: 19900 });
  const rows = await queryDb<{ status: string; total_paise: number; responded_at: Date | null }>(
    "SELECT status, total_paise, responded_at FROM estimates WHERE booking_id = ? ORDER BY id",
    [id],
  );
  expect(rows).toEqual([
    { status: "rejected", total_paise: 80000, responded_at: null }, // superseded by the revision
    { status: "rejected", total_paise: 60000, responded_at: expect.any(Date) },
  ]);
  const [ev] = await queryDb<{ payload: string | { reason: string } }>(
    "SELECT payload FROM booking_events WHERE booking_id = ? AND event = 'estimate_rejected'",
    [id],
  );
  expect(typeof ev!.payload === "string" ? JSON.parse(ev!.payload) : ev!.payload).toMatchObject({ reason: "Too costly right now" });
});

test("the builder is only for an inspecting job of your own, and speaks Hindi", async ({ page, browser }) => {
  test.slow(); // three sign-ins: two partners and the booking's customer
  const { id } = await inspectingJob(page, browser, "assigned");

  // Not inspecting yet: back to the job.
  await page.goto(`/en/partner/jobs/${id}/estimate`);
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}$`));

  await queryDb("UPDATE bookings SET status = 'inspecting', updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
  await page.goto(`/hi/partner/jobs/${id}/estimate`);
  await expect(page.getByRole("heading", { level: 1, name: "एस्टीमेट भेजें" })).toBeVisible();
  await expect(page.getByTestId("quick-pick").filter({ hasText: "गैस रिफ़िल (पूरी)" })).toBeVisible();

  // Someone else's job.
  await page.context().clearCookies();
  await approvedPartner(page, "Other Partner");
  await page.goto(`/en/partner/jobs/${id}/estimate`);
  await expect(page.getByText("Page not found")).toBeVisible();
  await expect(page.getByTestId("quick-pick")).toHaveCount(0);
});
