import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { customerWithAddress, loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T13 (09 §7.3, §7.5): banners. A website-top banner shows to every visitor, its link is
 * counted and × hides it. A scheduled "Winter offer" for Begusarai on the customer app's home
 * appears only for a Begusarai customer, only between its start and end (no republish, no cron).
 *
 * Its own Playwright project after "faqs" ("banners"): a banner shows on every page of its
 * placement. The rows that were there are put back at the end.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const MIN = 60_000;

type Row = Record<string, unknown>;
let saved: Row[] = [];

async function reinsert(rows: Row[]) {
  for (const row of rows) {
    const columns = Object.keys(row);
    const values = columns.map((c) => {
      const v = row[c];
      return v !== null && typeof v === "object" && !(v instanceof Date) && !Buffer.isBuffer(v) ? JSON.stringify(v) : v;
    });
    await queryDb(`INSERT INTO cms_banners (${columns.map((c) => `\`${c}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, values);
  }
}

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Banner Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Banner Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** A time as the form's `datetime-local` value in India time. */
const ist = (ms: number) => new Date(ms + 330 * MIN).toISOString().slice(0, 16);

/** Reloads `path` until `check` passes. */
async function eventually(page: Page, path: string, check: () => Promise<void>, timeout = 60_000) {
  await expect(async () => {
    await page.goto(path);
    await check();
  }).toPass({ timeout, intervals: [2_000, 5_000] });
}

async function newBanner(page: Page, fill: (form: ReturnType<Page["getByTestId"]>) => Promise<void>) {
  await page.goto("/en/admin/website/banners");
  await page.getByRole("button", { name: "New banner" }).filter({ visible: true }).click();
  const form = page.getByTestId("banner-form").filter({ visible: true });
  await fill(form);
  await form.getByLabel("Live on the website").check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();
}

test.beforeAll(async () => {
  saved = await queryDb<Row>("SELECT * FROM cms_banners");
  await queryDb("DELETE FROM cms_banners");
});

test.afterAll(async () => {
  // Only this run's banners are in the table now: drop their clicks, then them, then put back the rest.
  await queryDb("DELETE e FROM analytics_events e JOIN cms_banners b ON b.id = JSON_UNQUOTE(JSON_EXTRACT(e.props, '$.banner')) WHERE e.event = 'banner_clicked'");
  await queryDb("DELETE FROM cms_banners");
  await reinsert(saved);
});

test("a website-top banner: every visitor, both languages, the link is counted, × hides it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/banners");
  await newBanner(page, async (form) => {
    await form.getByLabel(/Website top/).check();
    await expect(form.getByText("Website visitors aren't signed in, so website-top banners show in every city.")).toBeVisible();
    await expect(form.getByLabel("Begusarai")).toBeDisabled();
    await form.getByLabel("Message · English").fill(`AC service week ${RAND}: {{warranty_days}}-day warranty`);
    await form.getByLabel("Message · हिंदी").fill(`AC सर्विस सप्ताह ${RAND}`);
    await form.getByLabel("Link (optional)").fill("/services/ac-repair");
    await form.getByLabel("Style").selectOption("info");
    await expect(form.getByTestId("banner-previews").getByTestId("banner-preview").first()).toContainText(/AC service week .*: \d+-day warranty/);
  });
  await expect(page.getByRole("region", { name: "Live" }).filter({ visible: true })).toContainText(`AC service week ${RAND}`);

  const visitor = await (await browser.newContext()).newPage();
  const strip = visitor.getByTestId("banner").filter({ visible: true });
  await eventually(visitor, "/hi", async () => {
    await expect(strip).toContainText(`AC सर्विस सप्ताह ${RAND}`, { timeout: 1_000 });
  });
  await eventually(visitor, "/en", async () => {
    await expect(strip).toContainText(`AC service week ${RAND}`, { timeout: 1_000 });
  });
  await expect(strip).toHaveAttribute("data-placement", "site_top");

  await strip.getByRole("link").click();
  await expect(visitor).toHaveURL(/\/en\/services\/ac-repair$/);
  await expect(async () => {
    const [row] = await queryDb<{ n: number }>("SELECT COUNT(*) AS n FROM analytics_events WHERE event = 'banner_clicked' AND JSON_UNQUOTE(JSON_EXTRACT(props, '$.surface')) = 'site_top' AND created_at > UTC_TIMESTAMP(3) - INTERVAL 5 MINUTE");
    expect(Number(row!.n)).toBeGreaterThanOrEqual(1);
  }).toPass({ timeout: 15_000 });

  await visitor.getByTestId("banner").filter({ visible: true }).getByRole("button", { name: "Hide this announcement" }).click();
  await expect(visitor.getByTestId("banner").filter({ visible: true })).toHaveCount(0);
  await visitor.goto("/en/faq");
  await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(visitor.getByTestId("banner").filter({ visible: true })).toHaveCount(0);

  await page.goto("/en/admin/website/banners");
  await expect(page.getByRole("region", { name: "Live" }).filter({ visible: true })).toContainText("Clicks in the last 30 days: 1");
  await page.goto("/en/admin");
  await expect(page.getByTestId("content-banners").filter({ visible: true })).toHaveText("Banners: 1 live · 0 scheduled");
});

test("a scheduled Winter offer shows only to Begusarai customers, only between its start and end", async ({ page, browser }) => {
  test.setTimeout(480_000);
  // Two customers: one in Begusarai (the default), one moved to Patna.
  const bgs = await (await browser.newContext()).newPage();
  await customerWithAddress(bgs);
  const patna = await (await browser.newContext()).newPage();
  const patnaPhone = await customerWithAddress(patna);
  await queryDb("UPDATE addresses a JOIN profiles p ON p.id = a.user_id SET a.city = 'Patna', a.pincode = '800001' WHERE p.phone = ?", [`+91${patnaPhone}`]);

  // Starts at the next whole minute + 1, ends two minutes later (the form takes minutes).
  const start = Math.ceil(Date.now() / MIN) * MIN + MIN;
  const end = start + 2 * MIN;
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/banners");
  await newBanner(page, async (form) => {
    await form.getByLabel(/Customer app home/).check();
    await form.getByLabel("Message · English").fill(`Winter offer ${RAND}: geyser service`);
    await form.getByLabel("Message · हिंदी").fill(`सर्दी ऑफ़र ${RAND}: गीज़र सर्विस`);
    await form.getByLabel("Link (optional)").fill("/services/geyser-repair");
    await form.getByLabel("Style").selectOption("offer");
    await form.getByLabel("Begusarai").check();
    await form.getByLabel("Starts (India time)").fill(ist(start));
    await form.getByLabel("Ends (India time)").fill(ist(end));
  });
  await expect(page.getByRole("region", { name: "Scheduled" }).filter({ visible: true })).toContainText(`Winter offer ${RAND}`);

  const offer = (p: Page) => p.getByTestId("banner").filter({ visible: true }).filter({ hasText: `Winter offer ${RAND}` });
  // Before the start: nobody sees it.
  await bgs.goto("/en/app");
  await expect(bgs.getByRole("heading", { level: 1 })).toBeVisible();
  expect(Date.now()).toBeLessThan(start);
  await expect(offer(bgs)).toHaveCount(0);

  // After the start: the Begusarai customer does, the Patna customer doesn't.
  await eventually(
    bgs,
    "/en/app",
    async () => {
      await expect(offer(bgs)).toBeVisible({ timeout: 1_000 });
    },
    end - Date.now(),
  );
  expect(Date.now()).toBeGreaterThanOrEqual(start);
  await expect(offer(bgs)).toHaveAttribute("data-style", "offer");
  await patna.goto("/en/app");
  await expect(patna.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(offer(patna)).toHaveCount(0);
  await bgs.goto("/hi/app");
  await expect(bgs.getByTestId("banner").filter({ visible: true })).toContainText(`सर्दी ऑफ़र ${RAND}`);

  // After the end: gone, and the list says Ended. The banner streams in its own <Suspense>, so the
  // check reads the whole response (with this customer's cookies) rather than a page that may
  // still be streaming — an absent-yet banner would pass early.
  await expect(async () => {
    const res = await bgs.request.get("/en/app");
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-testid="address-chip"');
    expect(html).not.toContain(`Winter offer ${RAND}`);
  }).toPass({ intervals: [5_000], timeout: end - Date.now() + 3 * MIN });
  expect(Date.now()).toBeGreaterThanOrEqual(end);
  await bgs.goto("/en/app");
  await expect(bgs.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(offer(bgs)).toHaveCount(0);
  await page.goto("/en/admin/website/banners");
  await expect(page.getByRole("region", { name: "Ended" }).filter({ visible: true })).toContainText(`Winter offer ${RAND}`);
});
