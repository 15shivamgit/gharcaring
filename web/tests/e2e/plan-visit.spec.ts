import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, customerWithAddress, loginWithTestOtp, queryDb, staffMember } from "./helpers";

/*
 * P9-T09 (06 §18.3, 08): a plan visit. A customer with an active plan books with "Use my plan — no
 * visit fee" (the coupon box hidden), sees the plan on the booking and gets the visit back when
 * they cancel; a partner finishes a plan visit with nothing to repair and is paid the plan's visit
 * pay; staff see "Use plan" in the phone booking. The plan and purchases are made in MySQL.
 */

const TAG = randomUUID().replace(/-/g, "").slice(-6);
const PLAN = randomUUID();
const purchases: string[] = [];

test.beforeAll(async () => {
  // Not on sale (active 0): only these test purchases use it.
  await queryDb(
    "INSERT INTO plans (id, name_en, name_hi, summary_en, category_id, visits, months, price_paise, technician_pay_paise, active, sort_order) SELECT ?, ?, ?, '', id, 2, 12, 99900, 15000, 0, 99 FROM service_categories WHERE slug = 'ac-repair'",
    [PLAN, `E2E Visit Plan ${TAG}`, `E2E Visit Plan ${TAG}`],
  );
});

test.afterAll(async () => {
  if (purchases.length > 0) {
    const marks = purchases.map(() => "?").join(", ");
    // Bookings point at the purchases (ON DELETE restrict): unlink them first.
    await queryDb(`UPDATE bookings SET customer_plan_id = NULL WHERE customer_plan_id IN (${marks})`, purchases);
    await queryDb(`DELETE FROM customer_plans WHERE id IN (${marks})`, purchases);
  }
  await queryDb("DELETE FROM plans WHERE id = ?", [PLAN]);
});

/** An active purchase of the test plan at the customer's (only) saved address. */
async function activePlan(phone: string): Promise<string> {
  const id = randomUUID();
  await queryDb(
    `INSERT INTO customer_plans (id, customer_id, plan_id, address_id, category_id, name_en, name_hi, visits, months, price_paise, technician_pay_paise, status, visits_used, starts_on, ends_on, method, paid_at)
     SELECT ?, p.id, pl.id, a.id, pl.category_id, pl.name_en, pl.name_hi, 2, 12, 99900, 15000, 'active', 0, CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 YEAR), 'cash', UTC_TIMESTAMP(3)
     FROM profiles p JOIN addresses a ON a.user_id = p.id AND a.deleted_at IS NULL JOIN plans pl ON pl.id = ? WHERE p.phone = ? LIMIT 1`,
    [id, PLAN, `+91${phone}`],
  );
  purchases.push(id);
  return id;
}

const visitsUsed = async (id: string) => (await queryDb<{ n: number }>("SELECT visits_used AS n FROM customer_plans WHERE id = ?", [id]))[0]!.n;

async function toSlotStep(page: Page) {
  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/slot$/);
}

test("a customer books a plan visit with no visit fee and gets the visit back on cancel", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the customer books on a phone");
  test.slow();
  const phone = await customerWithAddress(page);
  const cp = await activePlan(phone);

  await toSlotStep(page);
  const choice = page.getByTestId("plan-choice").filter({ visible: true });
  await expect(choice).toContainText("Use my plan — no visit fee");
  await expect(choice).toContainText("2 of 2 visits left");
  await expect(choice.getByRole("checkbox")).toBeChecked();
  await expect(page.getByTestId("summary-fee").filter({ visible: true })).toHaveText("₹0");
  await expect(page.getByTestId("summary-plan").filter({ visible: true })).toHaveText("Covered by your plan");
  await expect(page.getByRole("button", { name: "Have a coupon or referral code?" })).toHaveCount(0);

  // Off: an ordinary booking with the visit fee and the coupon box; on again for this one.
  await choice.getByRole("checkbox").uncheck();
  await expect(page.getByTestId("summary-fee").filter({ visible: true })).toHaveText("₹199");
  await expect(page.getByRole("button", { name: "Have a coupon or referral code?" })).toBeVisible();
  await choice.getByRole("checkbox").check();

  await page.locator('label:has(input[name="timeSlot"]:not([disabled]))').first().click();
  await page.getByRole("button", { name: "Confirm booking" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  const id = page.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
  await expect(page.getByTestId("plan-line")).toContainText(/Covered by your plan GCP-[0-9A-F]{8}/);
  const [row] = await queryDb<{ customer_plan_id: string; inspection_fee_paise: number; total_due_paise: number }>(
    "SELECT customer_plan_id, inspection_fee_paise, total_due_paise FROM bookings WHERE id = ?",
    [id],
  );
  expect(row).toEqual({ customer_plan_id: cp, inspection_fee_paise: 0, total_due_paise: 0 });
  expect(await visitsUsed(cp)).toBe(1);

  await page.getByRole("button", { name: "Cancel booking" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByTestId("cancel-plan-back")).toHaveText("This visit goes back to your plan.");
  await sheet.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page.getByTestId("booking-status")).toContainText("Cancelled");
  await expect.poll(() => visitsUsed(cp)).toBe(0);
});

test("a partner finishes a plan visit with nothing to repair and is paid the plan's visit pay", async ({ page, browser, isMobile }) => {
  test.skip(!isMobile, "the partner app is used on a phone");
  test.slow();
  // The customer books a plan visit in their own browser.
  const context = await browser.newContext();
  const customer = await context.newPage();
  const phone = await customerWithAddress(customer);
  const cp = await activePlan(phone);
  await toSlotStep(customer);
  await customer.locator('label:has(input[name="timeSlot"]:not([disabled]))').first().click();
  await customer.getByRole("button", { name: "Confirm booking" }).filter({ visible: true }).click();
  await expect(customer).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?booked=1$/);
  const id = customer.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
  await context.close();

  const mechanicId = await approvedPartner(page);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, status = 'inspecting', assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [mechanicId, id],
  );
  await page.goto(`/en/partner/jobs/${id}`);
  await expect(page.getByTestId("job-plan")).toContainText("GharCare pays you ₹150 for this visit");
  await expect(page.getByTestId("job-plan-pay")).toContainText("+₹150");
  await expect(page.getByTestId("job-action")).toContainText("Send estimate");
  await page.getByTestId("job-finish-visit").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByTestId("collect-amount")).toHaveText("₹0");
  await sheet.getByRole("radio", { name: /^Cash/ }).check();
  await page.getByTestId("collect-confirm").click();
  await expect(page.getByTestId("job-status")).toHaveText("Completed");

  const [b] = await queryDb<{ status: string; payment_status: string }>("SELECT status, payment_status FROM bookings WHERE id = ?", [id]);
  expect(b).toEqual({ status: "completed", payment_status: "paid" });
  const ledger = await queryDb<{ entry_type: string; amount_paise: number }>("SELECT entry_type, amount_paise FROM mechanic_ledger WHERE booking_id = ?", [id]);
  expect(ledger).toEqual([{ entry_type: "plan_visit", amount_paise: 15000 }]);
  expect(await visitsUsed(cp)).toBe(1);
});

test("staff see Use plan in the phone booking for the caller's home and service", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "the admin console runs on a desktop");
  test.slow();
  const context = await browser.newContext();
  const phone = await customerWithAddress(await context.newPage());
  await context.close();
  await activePlan(phone);

  await loginWithTestOtp(page, await staffMember("ops_agent", ["Begusarai"], "Plan Desk"), "/en/admin/bookings/new");
  await page.getByLabel("Customer's mobile number").fill(phone);
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByTestId("caller-card")).toBeVisible();
  const [ac] = await queryDb<{ id: string }>("SELECT id FROM service_categories WHERE slug = 'ac-repair'");
  await page.getByRole("region", { name: "3. Service and problem" }).getByLabel("Service").selectOption(ac!.id);
  const plan = page.getByTestId("nb-plan");
  await expect(plan).toContainText("Use plan: no visit fee (visits left: 2)");
  await expect(plan.getByRole("checkbox")).not.toBeChecked();
});
