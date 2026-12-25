import { randomUUID } from "node:crypto";
import { expect, test, type Browser } from "@playwright/test";
import { customerWithAddress, loginWithTestOtp, queryDb, staffMember } from "./helpers";

/*
 * P9-T10 (06 §18.4, 08): the daily plan-reminders cron. A customer's plan whose last day was
 * yesterday is marked expired; the customer sees "has ended" in Alerts, and its receipt offers
 * Buy again (the plan is on sale); Admin → Plans shows the plan's sold count and revenue. The plan
 * is switched on and off through the admin form, so the cached list of plans on sale refreshes.
 */

test.skip(({ isMobile }) => !isMobile, "the customer opens it on a phone");

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const TAG = randomUUID().replace(/-/g, "").slice(-6);
const NAME = `E2E Renew Plan ${TAG}`;
const PLAN = randomUUID();
let manager: string | null = null;
let offered = false;

async function setOffered(browser: Browser, phone: string, on: boolean) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, phone);
  await page.goto(`/en/admin/plans/${PLAN}`);
  const form = page.getByTestId("plan-form").filter({ visible: true });
  await form.getByLabel(/^Offer this plan/).setChecked(on);
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Plan saved." })).toBeVisible();
  await context.close();
}

test.beforeAll(async () => {
  await queryDb(
    "INSERT INTO plans (id, name_en, name_hi, summary_en, category_id, visits, months, price_paise, technician_pay_paise, active, sort_order) SELECT ?, ?, ?, 'Two services a year', id, 2, 12, 34900, 10000, 0, 5 FROM service_categories WHERE slug = 'ac-repair'",
    [PLAN, NAME, NAME],
  );
});

test.afterAll(async ({ browser }) => {
  test.setTimeout(90_000);
  if (manager && offered) {
    try {
      await setOffered(browser, manager, false);
    } catch (error) {
      console.warn("[e2e] could not switch the test plan off", error);
    }
  }
  await queryDb("UPDATE bookings b JOIN customer_plans cp ON cp.id = b.customer_plan_id SET b.customer_plan_id = NULL WHERE cp.plan_id = ?", [PLAN]);
  await queryDb("DELETE FROM customer_plans WHERE plan_id = ?", [PLAN]);
  await queryDb("DELETE FROM admin_audit_log WHERE target_id = ?", [PLAN]);
  await queryDb("DELETE FROM plans WHERE id = ?", [PLAN]);
});

test("an ended plan expires, the customer is told and can buy it again; Admin → Plans counts it", async ({ page, browser, request }) => {
  test.slow();
  manager = await staffMember("ops_manager", [], "Plans Lead");
  await setOffered(browser, manager, true);
  offered = true;

  const phone = await customerWithAddress(page);
  const cp = randomUUID();
  await queryDb(
    `INSERT INTO customer_plans (id, customer_id, plan_id, address_id, category_id, name_en, name_hi, visits, months, price_paise, technician_pay_paise, status, visits_used, starts_on, ends_on, method, paid_at)
     SELECT ?, p.id, pl.id, a.id, pl.category_id, pl.name_en, pl.name_hi, 2, 12, 34900, 10000, 'active', 1, DATE_SUB(CURDATE(), INTERVAL 1 YEAR), DATE_SUB(CURDATE(), INTERVAL 1 DAY), 'cash', UTC_TIMESTAMP(3)
     FROM profiles p JOIN addresses a ON a.user_id = p.id AND a.deleted_at IS NULL JOIN plans pl ON pl.id = ? WHERE p.phone = ? LIMIT 1`,
    [cp, PLAN, `+91${phone}`],
  );

  const run = await request.get("/api/cron/plan-reminders", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(run.status()).toBe(200);
  expect((await run.json()).expired).toBeGreaterThanOrEqual(1);
  const [row] = await queryDb<{ status: string }>("SELECT status FROM customer_plans WHERE id = ?", [cp]);
  expect(row!.status).toBe("expired");

  await page.goto("/en/app/notifications");
  const notice = page.getByTestId("notification").filter({ hasText: `${NAME} has ended` });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Buy it again in the app");
  await notice.click();
  await expect(page).toHaveURL(new RegExp(`/en/app/plans/${cp}$`));
  const ended = page.getByTestId("plan-ended").filter({ visible: true });
  await expect(ended).toContainText("This plan has ended.");
  await expect(ended.getByTestId("plan-buy-again")).toHaveAttribute("href", `/en/app/plans/buy/${PLAN}`);

  // Admin → Plans: this plan sold once (₹349), none active now.
  const context = await browser.newContext();
  const admin = await context.newPage();
  await loginWithTestOtp(admin, manager, "/en/admin/plans");
  await expect(admin.getByTestId("plan-totals")).toBeVisible();
  const line = admin.locator(`[data-plan="${PLAN}"]`);
  await expect(line.locator('[data-col="sold"]')).toHaveText("1");
  await expect(line.locator('[data-col="active"]')).toHaveText("0");
  await expect(line.locator('[data-col="revenue"]')).toHaveText("₹349");
  await context.close();
});
