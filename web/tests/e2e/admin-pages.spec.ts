import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T11 (09 §7.3): a content editor makes a new page (an app route's address is refused), writes
 * it in English and Hindi, publishes it and visitors see it at /{locale}/{slug}; then schedules a
 * change, which the `cms-publish` cron publishes when its time comes. The footer links the legal
 * pages. The page is deleted at the end. (Re-consent is site-wide: consent.spec.ts.)
 *
 * Staff screens on a desktop, so it runs once.
 */

test.skip(({ isMobile }) => isMobile, "staff screens; run once on desktop");

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const RAND = Math.random().toString(36).slice(2, 8);
const SLUG = `e2e-careers-${RAND}`;

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Pages Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Pages Editor"]);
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

/** Tomorrow at 10:00 India time, as the date-time picker takes it. */
function tomorrowIst(): string {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000 + 24 * 60 * 60 * 1000);
  return `${ist.toISOString().slice(0, 10)}T10:00`;
}

test.afterAll(async () => {
  await queryDb("DELETE v FROM cms_page_versions v JOIN cms_pages p ON p.id = v.page_id WHERE p.slug = ?", [SLUG]);
  await queryDb("DELETE FROM cms_pages WHERE slug = ?", [SLUG]);
});

test("a content editor makes a page in both languages, publishes it, and a scheduled change goes out with the cron", async ({ page, browser, request }) => {
  test.setTimeout(240_000);
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();

  await loginWithTestOtp(page, await contentEditor());
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.getByRole("complementary").getByRole("link", { name: "Website" }).click();
  await page.getByRole("navigation", { name: "Website" }).filter({ visible: true }).getByRole("link", { name: "Pages", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/admin\/website\/pages$/);
  const table = page.getByTestId("pages-table").filter({ visible: true });
  for (const slug of ["about", "contact", "privacy", "terms", "refund-policy", "partner-terms"]) await expect(table.getByTestId(`page-row-${slug}`)).toContainText(`/${slug} · built in`);

  // An app route's address is refused; a free one opens the editor.
  const form = page.getByTestId("new-page").filter({ visible: true });
  await form.getByLabel("Web address").fill("login");
  await form.getByLabel("Title (English)").fill(`Careers ${RAND}`);
  await form.getByRole("button", { name: "New page" }).click();
  await expect(form.getByText("This web address is already used by a page or a screen of the app.")).toBeVisible();
  await form.getByLabel("Web address").fill(SLUG);
  await form.getByRole("button", { name: "New page" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/website/pages/${SLUG}$`));
  // Not live yet: a real 404 (the page waits for its content, ensureStatic).
  expect((await visitor.goto(`/en/${SLUG}`))!.status()).toBe(404);
  await expect(visitor.getByRole("heading", { name: /Page not found/ })).toBeVisible();

  // Both languages, then publish now.
  const editor = page.getByTestId("page-editor").filter({ visible: true });
  const en = editor.getByTestId("page-en");
  const hi = editor.getByTestId("page-hi");
  await expect(en.getByLabel("Title", { exact: true })).toHaveValue(`Careers ${RAND}`);
  await en.getByLabel("Text", { exact: true }).fill("## Join us\n\nWe hire **technicians** in Begusarai.");
  await hi.getByLabel("Title", { exact: true }).fill(`करियर ${RAND}`);
  await hi.getByLabel("Text", { exact: true }).fill("हम बेगूसराय में **तकनीशियन** रखते हैं।");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByTestId("save-state")).toHaveText(/^Saved /);
  const panel = editor.getByTestId("publish-panel");
  await expect(panel.getByRole("checkbox")).toHaveCount(0); // re-accept is for legal pages
  await panel.getByLabel("Note (optional)").fill(`E2E ${RAND}`);
  await panel.getByTestId("page-publish").click();
  await expect(editor.getByText("Published. The live page updates within a minute.")).toBeVisible();
  await expect(editor.getByTestId("page-status")).toHaveText("Live");
  await expect(editor.getByTestId("page-versions")).toContainText(`E2E ${RAND}`);

  await eventually(visitor, `/en/${SLUG}`, async () => {
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(`Careers ${RAND}`, { timeout: 1_000 });
  });
  await expect(visitor.getByTestId("content-page").getByRole("heading", { name: "Join us" })).toBeVisible();
  await expect(visitor.getByTestId("content-page").locator("strong")).toHaveText("technicians");
  await expect(visitor).toHaveTitle(new RegExp(`Careers ${RAND}`));
  await eventually(visitor, `/hi/${SLUG}`, async () => {
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(`करियर ${RAND}`, { timeout: 1_000 });
  });

  // A change scheduled for tomorrow: visitors keep the live text until the cron publishes it.
  await en.getByLabel("Title", { exact: true }).fill(`Careers v2 ${RAND}`);
  await panel.getByLabel("At a time").check();
  await panel.getByLabel("Date and time (India time)").fill(tomorrowIst());
  await panel.getByRole("button", { name: "Schedule" }).click();
  await expect(editor.getByText("Scheduled. The page goes live at that time.")).toBeVisible();
  await expect(editor.getByTestId("page-schedule")).toContainText("set by Pages Editor");
  await expect(editor.getByTestId("page-status")).toContainText("Scheduled");

  expect((await request.get("/api/cron/cms-publish")).status()).toBe(401);
  const early = await request.get("/api/cron/cms-publish", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(await early.json()).toEqual({ published: 0 });
  await visitor.goto(`/en/${SLUG}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(`Careers ${RAND}`);

  // Its time comes (moved back in MySQL, as if tomorrow had come): the next cron run publishes it.
  await queryDb("UPDATE cms_pages SET publish_at = UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE WHERE slug = ?", [SLUG]);
  const run = await request.post("/api/cron/cms-publish", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(await run.json()).toEqual({ published: 1 });
  await eventually(visitor, `/en/${SLUG}`, async () => {
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(`Careers v2 ${RAND}`, { timeout: 1_000 });
  });
  await page.reload();
  await expect(editor.getByTestId("page-status")).toHaveText("Live");
  await expect(editor.getByTestId("page-versions").getByRole("button", { name: "Restore as draft" })).toHaveCount(2);
  await expect(editor.getByTestId("page-versions")).toContainText("Pages Editor");

  // The footer links the legal pages; each opens with its title.
  await visitor.goto("/en");
  const legal = visitor.getByRole("navigation", { name: "Legal" });
  for (const [name, href] of [
    ["Privacy Policy", "/en/privacy"],
    ["Terms of Service", "/en/terms"],
    ["Refund policy", "/en/refund-policy"],
    ["Partner terms", "/en/partner-terms"],
  ] as const)
    await expect(legal.getByRole("link", { name })).toHaveAttribute("href", href);
  await legal.getByRole("link", { name: "Refund policy" }).click();
  await expect(visitor).toHaveURL(/\/en\/refund-policy$/);
  await expect(visitor.getByRole("heading", { level: 1 }).filter({ visible: true })).toHaveText("Refund & Cancellation Policy");
  await visitorContext.close();
});
