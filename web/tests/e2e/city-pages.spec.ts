import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * P8-T07 + AC-T14 (09 §7.3): a city × service page shows the code defaults and stays out of
 * Google until a content editor writes its local intro and publishes it from Website → SEO; then it
 * shows the intro and areas, loses noindex and joins the sitemap. Canonical + hreflang, JSON-LD
 * with the breadcrumb, 404 for an unknown city, and the service page links its city pages.
 *
 * Each project uses its own city so mobile and desktop don't share a row.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const CITY = { mobile: { key: "darbhanga", en: "Darbhanga" }, desktop: { key: "khagaria", en: "Khagaria" } };

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "SEO Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "SEO Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify([])]);
  return phone;
}

/** The visitor's page, reloaded until `check` passes (the live page updates on the next visit). */
async function eventually(page: Page, path: string, check: () => Promise<void>) {
  await expect(async () => {
    await page.goto(path);
    await check();
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 5_000] });
}

const cityOf = (project: string) => CITY[project === "mobile" ? "mobile" : "desktop"];

async function clear(city: string) {
  await queryDb("DELETE c FROM cms_city_service_content c JOIN service_categories s ON s.id = c.service_id WHERE c.city = ? AND s.slug = 'ac-repair'", [city]);
}

test.beforeEach(async ({}, info) => clear(cityOf(info.project.name).key));
test.afterEach(async ({}, info) => clear(cityOf(info.project.name).key));

test("a city page before publishing: code defaults, noindex, canonical + hreflang, JSON-LD; unknown city is 404", async ({ page }, info) => {
  const city = cityOf(info.project.name);
  const path = `/en/${city.key}/ac-repair`;
  await page.goto(path);
  const main = page.getByTestId("city-page").filter({ visible: true });
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(`AC Repair in ${city.en}`);
  await expect(main.getByTestId("city-intro")).toContainText(`Need AC Repair in ${city.en}?`);
  await expect(main.getByTestId("city-areas")).toHaveCount(0);
  await expect(main).toContainText(`How much does AC Repair cost in ${city.en}?`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/en/${city.key}/ac-repair$`));
  await expect(page.locator('link[rel="alternate"][hreflang="hi"]')).toHaveAttribute("href", new RegExp(`/hi/${city.key}/ac-repair$`));
  await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute("href", new RegExp(`/en/${city.key}/ac-repair$`));
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", new RegExp(`/en/${city.key}/ac-repair/opengraph-image`));
  const graph = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!) as { "@graph": { "@type": string }[] };
  expect(graph["@graph"].map((n) => n["@type"])).toEqual(expect.arrayContaining(["LocalBusiness", "Service", "BreadcrumbList"]));

  // Other services in the city, the same service in the other cities.
  await expect(main.getByRole("link", { name: "Begusarai", exact: true })).toHaveAttribute("href", "/en/begusarai/ac-repair");
  await expect(main.getByRole("link", { name: "Fridge Repair", exact: true })).toHaveAttribute("href", `/en/${city.key}/fridge-repair`);

  const og = new URL((await page.locator('meta[property="og:image"]').first().getAttribute("content"))!);
  const image = await page.request.get(og.pathname + og.search);
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toContain("image/png");

  expect((await page.goto("/en/delhi/ac-repair"))!.status()).toBe(404);
  expect((await page.goto(`/en/${city.key}/no-such-service`))!.status()).toBe(404);

  // The service page links its city pages.
  await page.goto("/en/services/ac-repair");
  const cities = page.getByTestId("service-cities").filter({ visible: true });
  await cities.getByRole("link", { name: city.en, exact: true }).click();
  await expect(page.getByTestId("city-page").filter({ visible: true }).getByRole("heading", { level: 1 })).toHaveText(`AC Repair in ${city.en}`);
});

test("Website → SEO: write the local intro, publish; the page shows it, drops noindex and is in the sitemap", async ({ page, browser }, info) => {
  test.setTimeout(180_000);
  const city = cityOf(info.project.name);
  const visitor = await (await browser.newContext()).newPage();
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/seo");

  await page.getByRole("link", { name: `AC Repair in ${city.en}: Not started` }).filter({ visible: true }).click();
  const form = page.locator("form").filter({ has: page.getByRole("group", { name: "Intro" }) }).filter({ visible: true });
  const intro = form.getByRole("group", { name: "Intro" });
  await intro.getByLabel("English").fill("Too short.");
  await form.getByLabel(/Published/).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("city-page-problems").filter({ visible: true })).toContainText("Intro (English): 80–1000 characters");

  const en = `${city.en} ${RAND}: our technicians reach most homes near the station and the main market the same day, with a 30-day warranty.`;
  await intro.getByLabel("English").fill(en);
  await intro.getByLabel("हिंदी").fill(`${RAND}: स्टेशन और मुख्य बाज़ार के पास ज़्यादातर घरों तक टेक्नीशियन उसी दिन पहुँचते हैं, 30 दिन की वारंटी के साथ।`);
  await form.getByRole("group", { name: "Areas covered" }).getByLabel("English").fill("Station Road\nMain Market\n station road ");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();

  await eventually(visitor, `/en/${city.key}/ac-repair`, async () => {
    await expect(visitor.getByTestId("city-intro").filter({ visible: true })).toHaveText(en, { timeout: 1_000 });
  });
  await expect(visitor.getByTestId("city-areas").filter({ visible: true }).getByRole("listitem")).toHaveText(["Station Road", "Main Market"]);
  await expect(visitor.locator('meta[name="robots"]')).toHaveCount(0);
  // Hindi falls back to the English areas.
  await visitor.goto(`/hi/${city.key}/ac-repair`);
  await expect(visitor.getByTestId("city-areas").filter({ visible: true }).getByRole("listitem")).toHaveText(["Station Road", "Main Market"]);

  await eventually(visitor, "/sitemap.xml", async () => {
    expect(await visitor.content()).toContain(`/en/${city.key}/ac-repair`);
  });

  // The grid counts it.
  await page.goto("/en/admin/website/seo");
  await expect(page.getByRole("link", { name: `AC Repair in ${city.en}: Published` }).filter({ visible: true })).toBeVisible();
});

test("service-page SEO: a draft saves and shows as not published", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the service row is shared by both projects");
  const phone = await contentEditor();
  await loginWithTestOtp(page, phone, "/en/admin/website/seo");
  const card = page.getByTestId("service-seo-ac-repair").filter({ visible: true });
  await card.getByRole("group", { name: "Search title" }).getByLabel("English").fill(`AC repair ${RAND}`);
  await card.getByRole("button", { name: "Save draft" }).click();
  await expect(card).toContainText("Changes not published");
  const [user] = await queryDb<{ id: string }>("SELECT id FROM user WHERE phone_number = ?", [`+91${phone}`]);
  await queryDb("DELETE FROM cms_blocks WHERE page = 'service:ac-repair' AND type = 'seo' AND status = 'draft' AND updated_by = ?", [user!.id]);
});
