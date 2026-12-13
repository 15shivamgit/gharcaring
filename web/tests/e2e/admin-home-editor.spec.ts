import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T10 (09 §7.1, §7.4): a content editor changes the hero headline in English and Hindi, saves
 * the draft, previews it on a phone-sized screen (visitors still see the old text), publishes, and
 * the live home page updates within a minute. Site settings save and show in the footer and on the
 * contact page. The home page and the email go back to their defaults at the end (other specs
 * read the home page's headline).
 *
 * Staff screens on a desktop, so it runs once.
 */

test.skip(({ isMobile }) => isMobile, "staff screens; run once on desktop");
test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const TITLE_EN = `Repairs made easy, ${RAND}`;
const TITLE_HI = `रिपेयर अब आसान, ${RAND}`;

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Home Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Home Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** The page's cache state: `x-nextjs-cache` (HIT, STALE, MISS) and its ETag, once it is cached. */
async function cached(page: Page, path: string): Promise<{ cache: string; etag: string }> {
  let last = { cache: "", etag: "" };
  await expect(async () => {
    const response = await page.request.get(path);
    last = { cache: response.headers()["x-nextjs-cache"] ?? "", etag: response.headers()["etag"] ?? "" };
    expect(last.cache).toBe("HIT");
  }).toPass({ timeout: 30_000 });
  return last;
}

/** The visitor's page, reloaded until `check` passes (the live page updates on the next visit). */
async function eventually(page: Page, path: string, check: () => Promise<void>) {
  await expect(async () => {
    await page.goto(path);
    await check();
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 5_000] });
}

test("a content editor changes the hero headline, previews it on a phone, publishes; site settings show on the site", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  const h1 = visitor.getByRole("heading", { level: 1 });

  await loginWithTestOtp(page, await contentEditor());
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.getByRole("complementary").getByRole("link", { name: "Website" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/website\/home$/);
  const editor = page.getByTestId("home-editor").filter({ visible: true });
  await expect(editor.getByTestId("home-sections").getByRole("listitem")).toHaveCount(9);

  // Edit both languages; Save draft (autosave would do it after 10 s).
  await editor.getByLabel("Headline, line 1 (English)").fill(TITLE_EN);
  await editor.getByLabel("Headline, line 1 (Hindi)").fill(TITLE_HI);
  await expect(editor.getByTestId("save-state")).toHaveText("Unsaved changes");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByTestId("save-state")).toHaveText(/^Saved /);
  await expect(editor.locator('li[data-type="hero"]')).toContainText("Unpublished changes");

  // Visitors still see the live headline.
  await visitor.goto("/en");
  await expect(h1).toContainText("Repairs made easy");
  await expect(h1).not.toContainText(RAND);

  // Preview opens in a new tab with the drafts; on a phone-sized screen it fits.
  const [preview] = await Promise.all([page.context().waitForEvent("page"), editor.getByRole("link", { name: "Preview Hindi" }).click()]);
  await preview.setViewportSize({ width: 390, height: 844 });
  await preview.waitForURL(/\/hi$/);
  await expect(preview.getByRole("heading", { level: 1 })).toContainText(TITLE_HI);
  await expect(preview.getByText("प्रीव्यू: आप बिना पब्लिश किए बदलाव देख रहे हैं।")).toBeVisible();
  await expect(preview.getByRole("button", { name: "प्रीव्यू बंद करें" })).toBeVisible();
  expect(await preview.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Leaving preview: back on the live page, without the Draft Mode cookie.
  await preview.getByRole("button", { name: "प्रीव्यू बंद करें" }).click();
  await expect(preview.getByRole("heading", { level: 1 })).not.toContainText(RAND);
  await expect(preview.getByText("प्रीव्यू: आप बिना पब्लिश किए बदलाव देख रहे हैं।")).toHaveCount(0);
  expect((await page.context().cookies()).some((c) => c.name === "__prerender_bypass")).toBe(false);
  await preview.close();

  // Publish with a note: the visitor's home page updates within a minute, in both languages.
  // Only the home page's cache is expired: a service page keeps its cached copy (same ETag).
  const homeBefore = await cached(visitor, "/en");
  const serviceBefore = await cached(visitor, "/en/services/geyser-repair");
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Publish the home page?" });
  await sheet.getByLabel("Note (optional)").fill(`E2E ${RAND}`);
  await sheet.getByRole("button", { name: "Publish now" }).click();
  await expect(editor.getByText("Published. The live home page shows it on the next visit.")).toBeVisible();
  await expect(editor.locator('li[data-type="hero"]')).toContainText("Live");
  await expect(editor.getByTestId("section-versions")).toContainText(`E2E ${RAND}`);
  await eventually(visitor, "/en", () => expect(h1).toContainText(TITLE_EN, { timeout: 1_000 }));
  await eventually(visitor, "/hi", () => expect(h1).toContainText(TITLE_HI, { timeout: 1_000 }));
  expect((await cached(visitor, "/en")).etag).not.toBe(homeBefore.etag);
  expect(await cached(visitor, "/en/services/geyser-repair")).toEqual(serviceBefore);

  // Site settings: a contact email shows in the footer and on the contact page.
  const email = `help-${RAND}@example.in`;
  await page.getByRole("navigation", { name: "Website" }).filter({ visible: true }).getByRole("link", { name: "Site settings" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/website\/settings$/);
  const settings = page.getByTestId("site-settings-form").filter({ visible: true });
  await settings.getByLabel("Email").fill(email);
  await settings.getByRole("button", { name: "Save and publish" }).click();
  await expect(settings.getByRole("status")).toHaveText("Saved. The website shows it on the next visit.");
  await eventually(visitor, "/en/contact", async () => {
    await expect(visitor.getByTestId("contact-details")).toContainText(email, { timeout: 1_000 });
    await expect(visitor.getByTestId("footer-contact")).toContainText(email, { timeout: 1_000 });
  });

  // Back to the defaults: the email cleared, the hero's texts back to today's.
  await settings.getByLabel("Email").fill("");
  await settings.getByRole("button", { name: "Save and publish" }).click();
  await expect(settings.getByRole("status")).toHaveText("Saved. The website shows it on the next visit.");
  await page.getByRole("navigation", { name: "Website" }).filter({ visible: true }).getByRole("link", { name: "Home page" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/website\/home$/);
  await editor.getByRole("button", { name: "Back to default" }).click();
  await expect(editor.getByLabel("Headline, line 1 (English)")).toHaveValue("Repairs made easy.");
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  await sheet.getByRole("button", { name: "Publish now" }).click();
  await expect(editor.getByText("Published. The live home page shows it on the next visit.")).toBeVisible();
  await eventually(visitor, "/en", () => expect(h1).not.toContainText(RAND, { timeout: 1_000 }));
  await eventually(visitor, "/en/contact", () => expect(visitor.getByText(email)).toHaveCount(0, { timeout: 1_000 }));
  await visitorContext.close();
});
