import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { loginWithTestOtp, queryDb, staffMember } from "./helpers";

/*
 * P9-T07 (06 §18.1, 08 §1.3): an ops manager adds an AMC plan in Admin → Plans, sees what GharCare
 * keeps as they type, can't save a plan that loses money, and edits it; an ops agent has no Plans.
 */

const TAG = randomUUID().replace(/-/g, "").slice(-6);
const name = `E2E Care ${TAG}`;

test.afterAll(async () => {
  await queryDb("DELETE FROM admin_audit_log WHERE target_id IN (SELECT id FROM plans WHERE name_en LIKE ?)", [`${name}%`]);
  await queryDb("DELETE FROM plans WHERE name_en LIKE ?", [`${name}%`]);
});

test("an ops manager adds and edits a plan", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.slow();
  await loginWithTestOtp(page, await staffMember("ops_manager", ["Begusarai"], "Plan Manager"));
  await page.goto("/en/admin/plans");
  await expect(page.getByRole("heading", { name: "AMC plans" })).toBeVisible();
  await page.getByRole("link", { name: "New plan" }).click();
  await expect(page).toHaveURL(/\/admin\/plans\/new$/);

  await page.getByRole("textbox", { name: "Name (English)" }).fill(name);
  await page.getByRole("textbox", { name: "Name (Hindi)" }).fill(`E2E केयर ${TAG}`);
  await page.getByRole("combobox", { name: "Service" }).selectOption({ label: "AC Repair" });
  // The labels also hold a hint, so their names start with the label.
  await page.getByRole("textbox", { name: /^Visits/ }).fill("3");
  await page.getByRole("textbox", { name: /^Price/ }).fill("399");
  await page.getByRole("textbox", { name: /^Technician pay/ }).fill("150");
  const margin = page.getByTestId("plan-margin");
  await expect(margin).toContainText("−₹51");
  await expect(margin).toContainText("Technician pay for all the visits is more than the price.");
  await page.getByRole("button", { name: "Create plan" }).click();
  await expect(page.getByText("Technician pay for all the visits can't be more than the plan's price.")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/plans\/new$/);

  await page.getByRole("textbox", { name: /^Technician pay/ }).fill("100");
  await expect(margin).toContainText("₹99");
  await page.getByRole("button", { name: "Create plan" }).click();
  await expect(page).toHaveURL(/\/admin\/plans\/[0-9a-f-]{36}\?saved=1$/);
  await expect(page.getByRole("status").filter({ hasText: "Plan saved." })).toBeVisible();
  const id = page.url().match(/plans\/([0-9a-f-]{36})/)![1]!;

  // The "new" page stays mounted hidden (cacheComponents): work in the visible form.
  const edit = page.getByTestId("plan-form").filter({ visible: true });
  await edit.getByLabel(/^Offer this plan/).check();
  await edit.getByRole("textbox", { name: "Name (English)" }).fill(`${name} Plus`);
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Plan saved." })).toBeVisible();
  await expect.poll(async () => (await queryDb<{ active: number }>("SELECT active FROM plans WHERE id = ?", [id]))[0]?.active).toBe(1);

  await page.getByRole("link", { name: "All plans" }).click();
  const row = page.getByTestId("admin-plans").filter({ visible: true }).locator(`tr[data-plan="${id}"]`);
  await expect(row).toContainText(`${name} Plus`);
  await expect(row).toContainText("3 visits · 12 months");
  await expect(row).toContainText("₹399");
  await expect(row).toContainText("about ₹99");
  await expect(row).toContainText("On");
  const [audit] = await queryDb<{ n: number }>("SELECT COUNT(*) AS n FROM admin_audit_log WHERE target_id = ? AND action IN ('plan.create', 'plan.update')", [id]);
  expect(Number(audit!.n)).toBe(2);

  // Off again through the form, so the cached customer lists (tag `plans`) drop it before afterAll deletes it.
  await page.goto(`/en/admin/plans/${id}`);
  const off = page.getByTestId("plan-form").filter({ visible: true });
  await off.getByLabel(/^Offer this plan/).uncheck();
  await off.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Plan saved." })).toBeVisible();
});

test("an ops agent has no Plans", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  await loginWithTestOtp(page, await staffMember("ops_agent", ["Begusarai"], "Plan Agent"));
  await expect(page.getByRole("link", { name: "Plans", exact: true })).toHaveCount(0);
  await page.goto("/en/admin/plans");
  await expect(page).toHaveURL(/\/en\/admin\?denied=1$/);
});
