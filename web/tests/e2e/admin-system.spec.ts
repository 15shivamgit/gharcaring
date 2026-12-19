import { expect, test } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * AC-T16 (09 §6.8) "done when": a stopped cron job shows red on Integrations health within one
 * cycle, and a deletion request is logged from the customer page and completed from the queue.
 * The audit log then lists the deletion.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const DEMO_ADMIN = "9999900001"; // super admin (seed --demo)

test("a stopped cron job turns red; a deletion request is completed from the queue and audited", async ({ page, browser, request, isMobile }) => {
  test.skip(isMobile, "the desktop admin console; run once");
  test.slow();
  const run = await request.get("/api/cron/cms-publish", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(run.status()).toBe(200);
  const { phone } = await seedBooking(browser, { cancelled: true });
  const customerId = (await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]))[0]!.id;

  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);

  // Integrations health: the job that just ran is green; started 8 minutes ago (a 5-minute job
  // that stopped) it is red.
  await page.getByRole("complementary").getByRole("link", { name: "Integrations health" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/health$/);
  const job = page.getByTestId("health-cron").filter({ visible: true }).locator('[data-job="cms-publish"]');
  await expect(job).toHaveAttribute("data-state", "green");
  await queryDb("UPDATE cron_runs SET last_started_at = UTC_TIMESTAMP(3) - INTERVAL 8 MINUTE, last_status = 'ok' WHERE job = 'cms-publish'");
  await page.reload();
  await expect(job).toHaveAttribute("data-state", "red");
  await expect(job).toContainText("Late — hasn't run on time");
  await expect(page.getByTestId("health-summary").filter({ visible: true })).toContainText("need action");

  // A deletion request that came by phone, logged on the customer's page.
  await page.goto(`/en/admin/customers/${customerId}`);
  const form = page.getByTestId("privacy-log").filter({ visible: true });
  await form.getByRole("combobox", { name: "Request" }).selectOption("delete");
  await form.getByRole("combobox", { name: "How it came" }).selectOption("phone");
  await form.getByLabel("Details (optional)").fill("Called the helpline");
  await form.getByRole("button", { name: "Log request" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/privacy\/[\w-]+$/);
  const requestId = page.url().split("/").at(-1)!;
  await expect(page.getByTestId("privacy-sla").filter({ visible: true })).toHaveText("30 days left");

  // The queue lists it; the request page deletes the account.
  await page.goto("/en/admin/privacy");
  const queue = page.getByTestId("privacy-requests").filter({ visible: true });
  const link = queue.locator(`a[href="/en/admin/privacy/${requestId}"]`);
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/privacy/${requestId}$`));
  await page.getByTestId("privacy-actions").filter({ visible: true }).getByRole("button", { name: "Delete the account" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this account?" });
  await dialog.getByRole("button", { name: "Delete the account" }).click();
  const record = page.getByTestId("privacy-record").filter({ visible: true });
  await expect(record).toContainText("Done by");
  await expect(page.getByTestId("privacy-erase").filter({ visible: true })).toContainText("Account deleted · erased on");
  await expect.poll(async () => (await queryDb<{ d: Date | null }>("SELECT deleted_at AS d FROM profiles WHERE id = ?", [customerId]))[0]?.d).not.toBeNull();
  const [row] = await queryDb<{ status: string }>("SELECT status FROM privacy_requests WHERE id = ?", [requestId]);
  expect(row?.status).toBe("done");

  // The audit log shows the deletion.
  await page.goto(`/en/admin/audit?action=privacy.account_delete&target=${customerId}`);
  const log = page.getByTestId("audit-log").filter({ visible: true });
  await expect(log.getByText("privacy.account_delete")).toBeVisible();
  await log.getByTestId("audit-details").locator("summary").filter({ visible: true }).first().click();
  await expect(log.getByText(requestId)).toBeVisible();
});
