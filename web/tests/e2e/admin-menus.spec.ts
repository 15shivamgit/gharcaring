import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T19 (09 §7.10): the menu builder. A content editor makes a "Careers" page (not published yet),
 * adds it to footer column 2 and saves the draft; publishing the menu is blocked because the page
 * isn't published. Once the page is published, the menu publishes and the live footer links it in
 * English and Hindi.
 *
 * Its own Playwright project after "slides" ("menus"): a published menu changes every page. The
 * menus that were there are put back at the end and the page is deleted.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const SLUG = `careers-${RAND}`;
const TITLE = `Careers ${RAND}`;
const TITLE_HI = `करियर ${RAND}`;

type Row = Record<string, unknown>;
let saved: Row[] = [];

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Menu Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Menu Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** Reloads `path` until `check` passes. */
async function eventually(page: Page, path: string, check: () => Promise<void>) {
  await expect(async () => {
    await page.goto(path);
    await check();
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 5_000] });
}

test.beforeAll(async () => {
  saved = await queryDb<Row>("SELECT * FROM cms_menus");
  await queryDb("DELETE FROM cms_menus");
});

test.afterAll(async () => {
  await queryDb("DELETE FROM cms_menus");
  for (const row of saved) {
    const columns = Object.keys(row);
    await queryDb(
      `INSERT INTO cms_menus (${columns.map((c) => `\`${c}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      columns.map((c) => (row[c] !== null && typeof row[c] === "object" && !(row[c] instanceof Date) ? JSON.stringify(row[c]) : row[c])),
    );
  }
  await queryDb("DELETE v FROM cms_page_versions v JOIN cms_pages p ON p.id = v.page_id WHERE p.slug = ?", [SLUG]);
  await queryDb("DELETE FROM cms_pages WHERE slug = ?", [SLUG]);
});

test("a page added to footer column 2 publishes only once the page is live, then shows on the site", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();

  // A new page, not published yet.
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/pages");
  const form = page.getByTestId("new-page").filter({ visible: true });
  await form.getByLabel("Web address").fill(SLUG);
  await form.getByLabel("Title (English)").fill(TITLE);
  await form.getByRole("button", { name: "New page" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/website/pages/${SLUG}$`));

  // Footer column 2 starts as today's footer; the page goes at the end.
  await page.goto("/en/admin/website/menus");
  const menus = page.getByRole("navigation", { name: "Menus" }).filter({ visible: true });
  await menus.getByRole("button", { name: /Footer column 2/ }).click();
  const editor = page.getByTestId("menu-editor").filter({ visible: true });
  await expect(editor.getByRole("heading", { name: "Footer column 2" })).toBeVisible();
  await expect(editor.getByText("Track booking", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Add item" }).click();
  const item = editor.getByTestId("menu-item-form");
  // The label wraps the select, so its text includes the options: find it by its accessible name.
  await item.getByRole("combobox", { name: "Page", exact: true }).selectOption(SLUG);
  await expect(item.getByRole("textbox", { name: "Label · English" })).toHaveValue(TITLE);
  await item.getByRole("textbox", { name: "Label · हिंदी" }).fill(TITLE_HI);
  await item.getByRole("button", { name: "Done" }).click();
  await expect(editor.getByText(`Page: /${SLUG} (not published)`)).toBeVisible();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByRole("status")).toHaveText("Draft saved. The website doesn't change until you publish.");

  // Publishing is blocked while the page isn't live.
  await editor.getByRole("button", { name: "Publish" }).click();
  await expect(editor.getByRole("alert")).toContainText("Fix these before publishing:");
  await expect(editor.getByTestId("menu-problems")).toHaveText(`${TITLE}: the page isn't published`);
  await visitor.goto("/en");
  await expect(visitor.getByTestId("footer-footer_col_2").getByRole("link", { name: TITLE })).toHaveCount(0);

  // Publish the page in both languages.
  await page.goto(`/en/admin/website/pages/${SLUG}`);
  const pageEditor = page.getByTestId("page-editor").filter({ visible: true });
  await pageEditor.getByTestId("page-en").getByLabel("Text", { exact: true }).fill("We hire technicians in Begusarai.");
  await pageEditor.getByTestId("page-hi").getByLabel("Title", { exact: true }).fill(TITLE_HI);
  await pageEditor.getByTestId("page-hi").getByLabel("Text", { exact: true }).fill("हम बेगूसराय में तकनीशियन रखते हैं।");
  await pageEditor.getByRole("button", { name: "Save draft" }).click();
  await expect(pageEditor.getByTestId("save-state")).toHaveText(/^Saved /);
  await pageEditor.getByTestId("publish-panel").getByTestId("page-publish").click();
  await expect(pageEditor.getByTestId("page-status")).toHaveText("Live");

  // Now the menu publishes.
  await page.goto("/en/admin/website/menus");
  await menus.getByRole("button", { name: /Footer column 2.*Changes not published/ }).click();
  await expect(editor.getByText(`Page: /${SLUG}`, { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Publish" }).click();
  await expect(editor.getByRole("status")).toHaveText("Published: the website shows this menu now.");
  await expect(menus.getByRole("button", { name: /Footer column 2.*Published/ })).toBeVisible();

  // The live footer, in both languages.
  await eventually(visitor, "/en", async () => {
    await expect(visitor.getByTestId("footer-footer_col_2").getByRole("link", { name: TITLE })).toHaveAttribute("href", `/en/${SLUG}`, { timeout: 1_000 });
  });
  await expect(visitor.getByTestId("footer-footer_col_2").getByRole("link", { name: "Track booking" })).toHaveAttribute("href", "/en/track");
  await eventually(visitor, "/hi", async () => {
    await expect(visitor.getByTestId("footer-footer_col_2").getByRole("link", { name: TITLE_HI })).toHaveAttribute("href", `/hi/${SLUG}`, { timeout: 1_000 });
  });
  await visitor.getByTestId("footer-footer_col_2").getByRole("link", { name: TITLE_HI }).click();
  await expect(visitor.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText(TITLE_HI);
  await visitorContext.close();
});
