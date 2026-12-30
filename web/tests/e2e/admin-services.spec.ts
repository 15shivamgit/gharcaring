import { expect, test } from "@playwright/test";
import { completeProfile, loginWithTestOtp, queryDb, randomTestNumber } from "./helpers";

/*
 * P2-T11: staff edit a service (fee, featured label, rate card row). The save expires the catalog
 * cache: the customer app shows it on the next load; prerendered website pages within a load or two.
 * The RO service is used because no other test checks its values; it is put back afterwards.
 */

const DEMO_ADMIN = "9999900001";
const SLUG = "ro-service";

type Row = { id: string; inspection_fee_paise: number; is_featured: number; featured_label_en: string | null; featured_label_hi: string | null; rate_card: unknown };

test("admin edits a service and customers see it right away", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "changes shared data; run once");
  test.slow();

  const [original] = await queryDb<Row>(
    "SELECT id, inspection_fee_paise, is_featured, featured_label_en, featured_label_hi, rate_card FROM service_categories WHERE slug = ?",
    [SLUG],
  );
  const newFeeRupees = original!.inspection_fee_paise / 100 + 1;
  const newFee = `₹${newFeeRupees.toLocaleString("en-IN")}`;

  try {
    await loginWithTestOtp(page, DEMO_ADMIN);
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.getByRole("link", { name: "Services", exact: true }).first().click();
    await expect(page).toHaveURL(/\/en\/admin\/services$/);
    await expect(page.getByTestId("admin-services").locator("tbody tr")).not.toHaveCount(0);
    await page.getByRole("link", { name: "Edit RO Service" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Edit RO Service" })).toBeVisible();
    await expect(page.getByLabel("Web address")).toHaveValue(SLUG); // editable since AC-T21 (admin-redirects.spec.ts)

    await page.getByLabel("Inspection fee (₹)").fill(String(newFeeRupees));
    const featured = page.getByLabel("Feature on the home screen");
    if (await featured.isChecked()) await featured.uncheck();
    await featured.check();
    await page.getByLabel("Label (English)").fill("Monsoon check-up");
    await page.getByLabel("Label (Hindi)").fill("मानसून जाँच");

    // A new rate card row, first with max below min → the server refuses and points at the field.
    const rows = page.getByTestId("rate-card-editor").getByRole("listitem");
    const before = await rows.count();
    await page.getByRole("button", { name: "Add row" }).click();
    const row = rows.nth(before);
    await row.getByLabel("Name (English)").fill("Tank cleaning (e2e)");
    await row.getByLabel("Name (Hindi)").fill("टंकी सफ़ाई");
    await row.getByLabel("Min ₹").fill("400");
    await row.getByLabel("Max ₹").fill("300");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Please check the highlighted fields.")).toBeVisible();
    await expect(row.getByText("Max must be at least the min.")).toBeVisible();
    await expect(row.getByLabel("Max ₹")).toHaveAttribute("aria-invalid", "true");

    await row.getByLabel("Max ₹").fill("600");
    // Move it to the top of the card.
    for (let i = before; i > 0; i--) await rows.nth(i).getByRole("button", { name: "Move up" }).click();
    await expect(rows.first().getByLabel("Name (English)")).toHaveValue("Tank cleaning (e2e)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

    // Stored in paise, with a key made from the name, first in the card; audit has old → new fee.
    const [saved] = await queryDb<{ fee: number; rate_card: { key: string; min_paise: number; max_paise: number }[] }>(
      "SELECT inspection_fee_paise AS fee, rate_card FROM service_categories WHERE slug = ?",
      [SLUG],
    );
    expect(saved!.fee).toBe(original!.inspection_fee_paise + 100);
    expect(saved!.rate_card[0]).toMatchObject({ key: "tank_cleaning_e2e", min_paise: 40000, max_paise: 60000 });
    const [audit] = await queryDb<{ payload: { before: Record<string, unknown>; after: Record<string, unknown> } }>(
      "SELECT payload FROM admin_audit_log WHERE target_id = ? AND action = 'category.update' ORDER BY id DESC LIMIT 1",
      [original!.id],
    );
    expect(audit!.payload.before.inspectionFeePaise).toBe(original!.inspection_fee_paise);
    expect(audit!.payload.after.inspectionFeePaise).toBe(original!.inspection_fee_paise + 100);

    // The next load is fresh, unless the page was being rendered during the save: then ~5 s later
    // (lib/cache/expire-tags.ts), hence the reloads.
    const visitorContext = await browser.newContext();
    const visitor = await visitorContext.newPage();
    await loginWithTestOtp(visitor, randomTestNumber());
    await visitor.getByRole("button", { name: /I need a service/ }).click();
    await completeProfile(visitor);
    await expect(visitor).toHaveURL(/\/en\/app$/);
    await expect(async () => {
      await visitor.reload();
      await expect(visitor.getByRole("region", { name: "In season" })).toContainText("Monsoon check-up", { timeout: 2_000 });
    }).toPass({ timeout: 20_000, intervals: [1_000] });
    await expect(visitor.getByTestId("service-grid").getByRole("link", { name: /RO Service/ })).toContainText(newFee);

    // The public service page is prerendered: it may serve the old copy once while it rebuilds.
    const rates = visitor.getByRole("region", { name: "Common repairs & usual prices" });
    await expect(async () => {
      await visitor.goto(`/en/services/${SLUG}`);
      await expect(visitor.getByText("Monsoon check-up")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 20_000, intervals: [1_000] });
    await expect(rates).toContainText("Tank cleaning (e2e)");
    await expect(rates).toContainText("₹400 – ₹600");
    // Visible: the closed "Common questions" answers mention the lowest fee too.
    await expect(visitor.getByText(newFee).filter({ visible: true }).first()).toBeVisible();
    await visitorContext.close();
  } finally {
    await queryDb(
      "UPDATE service_categories SET inspection_fee_paise = ?, is_featured = ?, featured_label_en = ?, featured_label_hi = ?, rate_card = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [original!.inspection_fee_paise, original!.is_featured, original!.featured_label_en, original!.featured_label_hi, JSON.stringify(original!.rate_card), original!.id],
    );
  }
});

test("customers can't open the staff services pages", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  await loginWithTestOtp(page, randomTestNumber());
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page);
  await page.goto("/en/admin/services");
  await expect(page).toHaveURL(/\/en\/app$/);
});

test("new service: a used web address is refused", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  await loginWithTestOtp(page, DEMO_ADMIN);
  await page.goto("/en/admin/services/new");
  await page.getByLabel("Name (English)").first().fill("Second AC");
  await page.getByLabel("Name (Hindi)").first().fill("दूसरा AC");
  await page.getByLabel("Description (English)").fill("Duplicate slug check");
  await page.getByLabel("Description (Hindi)").fill("डुप्लिकेट जाँच");
  await page.getByLabel("Web address").fill("ac-repair");
  await page.getByRole("button", { name: "Create service" }).click();
  await expect(page.getByText("Please check the highlighted fields.")).toBeVisible();
  await expect(page.locator("#slug-error")).toHaveText("This web address is already used by another service.");
  await expect(page.getByLabel("Web address")).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/admin\/services\/new$/);
});
