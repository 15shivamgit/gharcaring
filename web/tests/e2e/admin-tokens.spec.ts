import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T24 (09 §7.8): pages use live tokens. Changing the warranty days in Settings changes the
 * Terms page (built-in text, `{{warranty_days}}`) with no republish. A page with an [OWNER: …]
 * placeholder can't be published: the editor lists it under the text, the Pages list and the
 * dashboard count it; once filled in, the page publishes with today's values.
 *
 * Its own Playwright project after the others ("tokens"): the warranty days and the Terms page
 * are site-wide. Both are put back at the end.
 */

// One worker, in order: the second test reads the warranty days the first one puts back.
test.describe.configure({ mode: "serial" });

const DEMO_ADMIN = "9999900001"; // db/seed/demo.ts
const RAND = Math.random().toString(36).slice(2, 8);
const SLUG = `e2e-offers-${RAND}`;

type Row = Record<string, unknown>;
let saved: { pages: Row[]; versions: Row[]; warranty: unknown };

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

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Tokens Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Tokens Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** The visitor's page, reloaded until `check` passes (the live page updates on the next visit). */
async function eventually(page: Page, path: string, check: () => Promise<void>) {
  await expect(async () => {
    await page.goto(path);
    await check();
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 5_000] });
}

async function setWarranty(page: Page, days: number) {
  await page.goto("/en/admin/settings");
  await page.getByRole("tab", { name: "Bookings & fees" }).click();
  await page.getByLabel("Repair warranty (days)").fill(String(days));
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
}

test.beforeAll(async () => {
  const pages = await queryDb<Row>("SELECT * FROM cms_pages WHERE slug = 'terms'");
  saved = {
    pages,
    versions: pages.length ? await queryDb<Row>("SELECT * FROM cms_page_versions WHERE page_id IN (?)", [pages.map((p) => p.id)]) : [],
    warranty: (await queryDb<{ value: unknown }>("SELECT value FROM app_settings WHERE `key` = 'warranty_days'"))[0]?.value,
  };
  // The built-in Terms text (it uses {{warranty_days}}).
  await queryDb("DELETE v FROM cms_page_versions v JOIN cms_pages p ON p.id = v.page_id WHERE p.slug = 'terms'");
  await queryDb("DELETE FROM cms_pages WHERE slug = 'terms'");
});

test.afterAll(async () => {
  await queryDb("DELETE v FROM cms_page_versions v JOIN cms_pages p ON p.id = v.page_id WHERE p.slug IN ('terms', ?)", [SLUG]);
  await queryDb("DELETE FROM cms_pages WHERE slug IN ('terms', ?)", [SLUG]);
  await reinsert("cms_pages", saved.pages);
  await reinsert("cms_page_versions", saved.versions);
  // A JSON column takes the value as JSON text (MySQL returns it parsed, MariaDB as text).
  await queryDb("DELETE FROM app_settings WHERE `key` = 'warranty_days'");
  if (saved.warranty !== undefined) {
    const value = typeof saved.warranty === "string" ? saved.warranty : JSON.stringify(saved.warranty);
    await queryDb("INSERT INTO app_settings (`key`, value) VALUES ('warranty_days', ?)", [value]);
  }
});

test("the warranty days in Settings show on the Terms page without a republish", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const visitor = await (await browser.newContext()).newPage();
  const terms = visitor.getByTestId("content-page");
  await visitor.goto("/en/terms");
  const before = Number((await terms.getByText(/-day warranty on the work done/).textContent())!.match(/(\d+)-day/)![1]);
  const next = before === 45 ? 40 : 45;

  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await setWarranty(page, next);
  try {
    await eventually(visitor, "/en/terms", async () => {
      await expect(terms).toContainText(`${next}-day warranty`, { timeout: 1_000 });
    });
    await eventually(visitor, "/hi/terms", async () => {
      await expect(terms).toContainText(`${next} दिन`, { timeout: 1_000 });
    });
  } finally {
    await setWarranty(page, before);
  }
  await eventually(visitor, "/en/terms", async () => {
    await expect(terms).toContainText(`${before}-day warranty`, { timeout: 1_000 });
  });
});

test("a page with a placeholder can't be published; filled in, it publishes with today's values", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const visitor = await (await browser.newContext()).newPage();
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/pages");
  const form = page.getByTestId("new-page").filter({ visible: true });
  await form.getByLabel("Web address").fill(SLUG);
  await form.getByLabel("Title (English)").fill(`Offers ${RAND}`);
  await form.getByRole("button", { name: "New page" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/website/pages/${SLUG}$`));

  const editor = page.getByTestId("page-editor").filter({ visible: true });
  const en = editor.getByTestId("page-en");
  const hi = editor.getByTestId("page-hi");
  const enText = en.getByLabel("Text", { exact: true });
  await enText.fill("Call [OWNER: offer phone] today. Warranty: ");
  // Insert token puts {{warranty_days}} at the caret.
  await enText.press("End");
  await en.getByRole("combobox", { name: "Insert token" }).selectOption("warranty_days");
  await expect(enText).toHaveValue("Call [OWNER: offer phone] today. Warranty: {{warranty_days}}");
  await expect(en.getByTestId("lint-en")).toContainText("Fill these before publishing: [OWNER: offer phone]");
  await hi.getByLabel("Title", { exact: true }).fill(`ऑफ़र ${RAND}`);
  await hi.getByLabel("Text", { exact: true }).fill("वारंटी: {{warranty_days}} दिन।");
  await expect(hi.getByTestId("lint-hi")).toHaveCount(0);

  // Publish is refused while the placeholder is there (no "Publish anyway" without the staging switch).
  const panel = editor.getByTestId("publish-panel");
  await panel.getByTestId("page-publish").click();
  await expect(editor.getByText("Fill these in before publishing:")).toBeVisible();
  await expect(editor.getByTestId("incomplete-fields")).toContainText("Placeholders [OWNER: …] · English");
  await expect(editor.getByTestId("publish-anyway")).toHaveCount(0);
  await expect(editor.getByTestId("page-status")).not.toHaveText("Live");
  expect((await visitor.goto(`/en/${SLUG}`))!.status()).toBe(404);

  // The Pages list and the dashboard count it.
  await page.goto("/en/admin/website/pages");
  await expect(page.getByTestId(`page-attention-${SLUG}`).filter({ visible: true })).toHaveText("1 to fix");
  await page.goto("/en/admin");
  await expect(page.getByTestId("content-attention").filter({ visible: true })).toContainText("Pages needing attention:");

  // Filled in: it publishes, and visitors see today's warranty days.
  await page.goto(`/en/admin/website/pages/${SLUG}`);
  await expect(enText).toBeEnabled();
  await enText.fill("Call 0612 000000 today. Warranty: {{warranty_days}} days.");
  await expect(en.getByTestId("lint-en")).toHaveCount(0);
  await panel.getByTestId("page-publish").click();
  await expect(editor.getByText("Published. The live page updates within a minute.")).toBeVisible();
  const [row] = await queryDb<{ value: unknown }>("SELECT value FROM app_settings WHERE `key` = 'warranty_days'");
  const days = row ? Number(typeof row.value === "string" ? JSON.parse(row.value) : row.value) : 30;
  await eventually(visitor, `/en/${SLUG}`, async () => {
    await expect(visitor.getByTestId("content-page")).toContainText(`Warranty: ${days} days.`, { timeout: 1_000 });
  });
  await page.goto("/en/admin/website/pages");
  await expect(page.getByTestId(`page-attention-${SLUG}`).filter({ visible: true })).toHaveText("—");
});
