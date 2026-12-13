import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T12 (09 §7.3): FAQs and testimonials. A content editor starts editing the built-in questions,
 * adds one for the home page and the AC repair page and publishes it; visitors see it on both. A
 * testimonial with the customer's consent, once published, shows on the home page.
 *
 * Its own Playwright project after "tokens" ("faqs"): both tables are site-wide (the support
 * spec reads the built-in FAQ). The rows that were there are put back at the end.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const QUESTION = `Do you fix inverter ACs ${RAND}?`;
const QUOTE = `Came on time and fixed it ${RAND}.`;

type Row = Record<string, unknown>;
let saved: { faqs: Row[]; testimonials: Row[] };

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
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "FAQ Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "FAQ Editor"]);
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

test.beforeAll(async () => {
  saved = { faqs: await queryDb<Row>("SELECT * FROM cms_faqs"), testimonials: await queryDb<Row>("SELECT * FROM cms_testimonials") };
  await queryDb("DELETE FROM cms_faqs");
  await queryDb("DELETE FROM cms_testimonials");
});

test.afterAll(async () => {
  await queryDb("DELETE FROM cms_faqs");
  await queryDb("DELETE FROM cms_testimonials");
  await reinsert("cms_faqs", saved.faqs);
  await reinsert("cms_testimonials", saved.testimonials);
});

test("built-in FAQs → start editing → a new question on the home page and the AC repair page", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const visitor = await (await browser.newContext()).newPage();
  const [ac] = await queryDb<{ id: string }>("SELECT id FROM service_categories WHERE slug = 'ac-repair'");
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/faqs");

  const builtin = page.getByTestId("faq-builtin").filter({ visible: true });
  await expect(builtin).toContainText("Built-in questions");
  await builtin.getByRole("button", { name: "Start editing these" }).click();
  await expect(page.getByText("Copied. The questions are yours to edit now.").filter({ visible: true })).toBeVisible();
  await expect(builtin).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Move down: /, disabled: false }).first()).toBeVisible();

  await page.getByRole("button", { name: "New question" }).filter({ visible: true }).click();
  const form = page.getByTestId("faq-form").filter({ visible: true });
  // A new question starts on the FAQ page; this one goes on the home page and AC repair only.
  await expect(form.getByLabel("FAQ page")).toBeChecked();
  await form.getByLabel("FAQ page").uncheck();
  await form.getByLabel("Home").check();
  await form.getByLabel("Service pages").check();
  await form.getByLabel("Service", { exact: true }).selectOption(ac!.id);
  const en = form.getByTestId("faq-en");
  const hi = form.getByTestId("faq-hi");
  await en.getByLabel("Question").fill(QUESTION);
  await en.getByLabel("Answer", { exact: true }).fill("Yes, with a **{{warranty_days}}-day** warranty.");
  await hi.getByLabel("Question").fill(`क्या आप इन्वर्टर एसी ठीक करते हैं ${RAND}?`);
  await hi.getByLabel("Answer", { exact: true }).fill("हाँ, **{{warranty_days}} दिन** की वारंटी के साथ।");
  await form.getByLabel("Live on the website").check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();

  const [row] = await queryDb<{ value: unknown }>("SELECT value FROM app_settings WHERE `key` = 'warranty_days'");
  const days = row ? Number(typeof row.value === "string" ? JSON.parse(row.value) : row.value) : 30;
  await eventually(visitor, "/en", async () => {
    const preview = visitor.locator('[data-section="faq_preview"]');
    await expect(preview).toContainText(QUESTION, { timeout: 1_000 });
    await preview.getByText(QUESTION).click();
    await expect(preview).toContainText(`Yes, with a ${days}-day warranty.`, { timeout: 1_000 });
  });
  await eventually(visitor, "/hi/services/ac-repair", async () => {
    await expect(visitor.getByTestId("service-faqs")).toContainText(`क्या आप इन्वर्टर एसी ठीक करते हैं ${RAND}?`, { timeout: 1_000 });
  });
  // Not placed on the FAQ page, so it isn't there; the copied questions still are.
  await visitor.goto("/en/faq");
  await expect(visitor.getByText(QUESTION)).toHaveCount(0);
  await expect(visitor.getByRole("main")).toContainText("How do I book a repair?");
});

test("a testimonial with the customer's consent shows on the home page once published", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/en");
  await expect(visitor.locator('[data-section="testimonials"]')).toHaveCount(0);

  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/testimonials");
  await page.getByRole("button", { name: "New testimonial" }).filter({ visible: true }).click();
  const form = page.getByTestId("testimonial-form").filter({ visible: true });
  await form.getByLabel("Name or initials").fill(`R. Kumar ${RAND}`);
  await form.getByLabel("City").selectOption("begusarai");
  await form.getByLabel("Rating").selectOption("4");
  await form.getByLabel("What they said · English").fill(QUOTE);
  await form.getByLabel("Live on the website").check();
  // No consent, no Hindi text: refused, with the reasons.
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByTestId("testimonial-problems")).toContainText("Customer's consent");

  await form.getByLabel("What they said · हिंदी").fill(`समय पर आए और ठीक कर दिया ${RAND}।`);
  await form.getByLabel(/The customer agreed/).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();

  await eventually(visitor, "/en", async () => {
    const section = visitor.locator('[data-section="testimonials"]');
    await expect(section).toContainText(QUOTE, { timeout: 1_000 });
    await expect(section).toContainText(`R. Kumar ${RAND}`);
    await expect(section.getByRole("img", { name: "4 out of 5 stars" })).toBeVisible();
  });
});
