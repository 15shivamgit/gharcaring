import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { completeProfile, loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T11 (09 §7.3 "Re-consent") "done when": publishing a legal page with "Requires users to
 * re-accept" shows the re-consent sheet to signed-in customers; I agree stores the new version (and
 * the message choices on the sheet, P8-T01) and the sheet is gone. The partner terms ask partners only.
 *
 * Every customer and partner is asked, so this file runs in its own Playwright project ("consent")
 * after every other test, and puts the pages and the consent versions back at the end.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const SLUGS = ["privacy", "partner-terms"];
type Row = Record<string, unknown>;
let saved: { pages: Row[]; versions: Row[]; consent: Row[] };

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Legal Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Legal Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** Puts rows read with queryDb back (JSON columns come back as objects). */
async function reinsert(table: string, rows: Row[]) {
  for (const row of rows) {
    const columns = Object.keys(row);
    const values = columns.map((c) => {
      const v = row[c];
      return v !== null && typeof v === "object" && !(v instanceof Date) && !Buffer.isBuffer(v) ? JSON.stringify(v) : v;
    });
    await queryDb(`INSERT INTO ${table} (${columns.map((c) => `\`${c}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, values);
  }
}

test.beforeAll(async () => {
  const pages = await queryDb<Row>("SELECT * FROM cms_pages WHERE slug IN (?)", [SLUGS]);
  saved = {
    pages,
    versions: pages.length ? await queryDb<Row>("SELECT * FROM cms_page_versions WHERE page_id IN (?)", [pages.map((p) => p.id)]) : [],
    consent: await queryDb<Row>("SELECT * FROM cms_settings WHERE `key` = 'consent'"),
  };
});

test.afterAll(async () => {
  await queryDb("DELETE v FROM cms_page_versions v JOIN cms_pages p ON p.id = v.page_id WHERE p.slug IN (?)", [SLUGS]);
  await queryDb("DELETE FROM cms_pages WHERE slug IN (?)", [SLUGS]);
  await queryDb("DELETE FROM cms_settings WHERE `key` = 'consent'");
  await reinsert("cms_pages", saved.pages);
  await reinsert("cms_page_versions", saved.versions);
  await reinsert("cms_settings", saved.consent);
});

test("a privacy update with re-accept shows customers the sheet until they agree; the partner terms don't ask customers", async ({ page, browser }) => {
  test.setTimeout(180_000);

  // A customer who accepted today's notice uses the app.
  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  const phone = await unusedTestNumber();
  await loginWithTestOtp(customer, phone);
  await customer.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(customer, "Consent Customer");
  await expect(customer).toHaveURL(/\/en\/app$/);
  const sheet = customer.getByRole("dialog", { name: "We've updated our terms" });
  await expect(sheet).toHaveCount(0);

  // The content editor updates the privacy notice and asks users to re-accept.
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/pages/privacy");
  const editor = page.getByTestId("page-editor").filter({ visible: true });
  await expect(editor.getByTestId("page-status")).toHaveText("Default text");
  const bodyEn = editor.getByTestId("page-en").getByLabel("Text", { exact: true });
  const bodyHi = editor.getByTestId("page-hi").getByLabel("Text", { exact: true });
  await bodyEn.fill(`${await bodyEn.inputValue()}\n\nUpdated ${RAND}: we keep call recordings for 30 days.`);
  await bodyHi.fill(`${await bodyHi.inputValue()}\n\nबदलाव ${RAND}: कॉल रिकॉर्डिंग 30 दिन रखी जाती है।`);
  const panel = editor.getByTestId("publish-panel");
  await expect(panel).toContainText("Every customer and partner sees a sheet with this page");
  await panel.getByRole("checkbox").check();
  await panel.getByLabel("Note (optional)").fill(`Recordings ${RAND}`);
  await panel.getByTestId("page-publish").click();
  await expect(editor.getByText("Published. The live page updates within a minute.")).toBeVisible();
  await expect(editor.getByTestId("page-versions")).toContainText("Users asked to re-accept");

  // The customer's next screen: the sheet, which Escape doesn't close; the page opens in a new tab.
  await customer.goto("/en/app");
  await expect(sheet).toBeVisible();
  await customer.keyboard.press("Escape");
  await expect(sheet).toBeVisible();
  const link = sheet.getByRole("link", { name: /Privacy Policy/ });
  await expect(link).toHaveAttribute("target", "_blank");
  const [notice] = await Promise.all([customerContext.waitForEvent("page"), link.click()]);
  await expect(notice).toHaveURL(/\/en\/privacy$/);
  await expect(notice.getByTestId("content-page")).toContainText(`Updated ${RAND}`);
  await expect(notice.getByTestId("last-updated")).toBeVisible();
  await notice.close();

  // The message choices (P8-T01) on the sheet: unticked as they are now; offers ticked here.
  const offers = sheet.getByRole("checkbox", { name: "Send me offers and tips on WhatsApp and SMS" });
  await expect(offers).not.toBeChecked();
  await expect(sheet.getByRole("checkbox", { name: "Also send my booking updates on WhatsApp" })).not.toBeChecked();
  await offers.check();

  // I agree: stored, and the sheet is gone (also after a reload).
  await sheet.getByRole("button", { name: "I agree" }).click();
  await expect(sheet).toHaveCount(0);
  await customer.reload();
  await expect(customer.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
  await expect(sheet).toHaveCount(0);
  const [consent] = await queryDb<{ value: { bumps: { version: string; slug: string }[] } }>("SELECT value FROM cms_settings WHERE `key` = 'consent'");
  const version = consent!.value.bumps.at(-1)!;
  expect(version.slug).toBe("privacy");
  const [profile] = await queryDb<{ consent_version: string }>("SELECT consent_version FROM profiles WHERE phone = ?", [`+91${phone}`]);
  expect(profile!.consent_version).toBe(version.version);
  const subscribers = await queryDb<{ source: string; unsubscribed_at: Date | null }>("SELECT source, unsubscribed_at FROM marketing_subscribers WHERE phone = ?", [`+91${phone}`]);
  expect(subscribers).toEqual([{ source: "app", unsubscribed_at: null }]);

  // The partner terms with re-accept: partners only, so the customer isn't asked.
  await page.goto("/en/admin/website/pages/partner-terms");
  await expect(panel).toContainText("Every partner sees a sheet with this page");
  const termsEn = editor.getByTestId("page-en").getByLabel("Text", { exact: true });
  await termsEn.fill(`${await termsEn.inputValue()}\n\nUpdated ${RAND}.`);
  await panel.getByRole("checkbox").check();
  await panel.getByTestId("page-publish").click();
  await expect(editor.getByText("Published. The live page updates within a minute.")).toBeVisible();
  await customer.goto("/en/app/bookings");
  await expect(customer.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await customerContext.close();
});
