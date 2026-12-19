import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T18 (09 §7.3, §7.5): hero slides. A content editor uploads a desktop and a phone picture,
 * schedules a slide (not shown, listed Scheduled), starts it now (shown on the home page instead of
 * the hero text), adds a second one and reorders them with Move up and by dragging; the home page
 * follows the order. Then the home page's LCP under a slow phone-like setup (4× CPU, 10 Mbit/s,
 * 40 ms) stays ≤ 2.0 s on desktop and phone, and the LCP element is in the first slide.
 *
 * Its own Playwright project after "banners" ("slides"): live slides replace every visitor's hero.
 * The rows that were there are put back at the end.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const MIN = 60_000;
const FIRST = `Same-day AC repair ${RAND}`;
const SECOND = `Geyser check ${RAND}`;

type Row = Record<string, unknown>;
let saved: Row[] = [];

async function reinsert(rows: Row[]) {
  for (const row of rows) {
    const columns = Object.keys(row);
    await queryDb(
      `INSERT INTO cms_hero_slides (${columns.map((c) => `\`${c}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      columns.map((c) => row[c]),
    );
  }
}

async function contentEditor(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Slide Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Slide Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** A picture drawn in the browser. */
async function picture(page: Page, width: number, height: number): Promise<Buffer> {
  const base64 = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#1f3a5f";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#f28c28";
      ctx.fillRect(w / 5, h / 5, (w * 3) / 5, (h * 3) / 5);
      return canvas.toDataURL("image/png").split(",")[1]!;
    },
    [width, height] as const,
  );
  return Buffer.from(base64, "base64");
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

/** The home page's slides, in their order (data-slide ids → titles). */
const homeTitles = (page: Page) => page.getByTestId("hero-slides").getByRole("heading", { level: 2, includeHidden: true }).allTextContents();

async function upload(page: Page, name: string, width: number, height: number): Promise<string> {
  // Disabled until hydrated (and while an upload runs): setInputFiles doesn't wait for that.
  const input = page.getByLabel("Upload image");
  await expect(input).toBeEnabled();
  await input.setInputFiles({ name: `${name}.png`, mimeType: "image/png", buffer: await picture(page, width, height) });
  await expect(page.getByRole("status")).toHaveText("Image uploaded.");
  const card = page.locator("[data-media]").filter({ visible: true }).filter({ hasText: name });
  return (await card.getAttribute("data-media"))!;
}

test.beforeAll(async () => {
  saved = await queryDb<Row>("SELECT * FROM cms_hero_slides");
  await queryDb("DELETE FROM cms_hero_slides");
});

test.afterAll(async () => {
  await queryDb("DELETE FROM cms_hero_slides");
  await reinsert(saved);
});

test("a scheduled slide shows once started; slides reorder with Move up and by dragging", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await loginWithTestOtp(page, await contentEditor(), "/en/admin/website/media");

  // Pictures from the media library: the desktop one described in both languages.
  const desktop = await upload(page, `Slide desktop ${RAND}`, 1600, 800);
  const phone = await upload(page, `Slide phone ${RAND}`, 600, 800);
  const card = page.locator(`[data-media="${desktop}"]`).filter({ visible: true });
  await card.getByRole("button", { name: `Edit details: Slide desktop ${RAND}` }).click();
  const details = page.getByRole("dialog", { name: "Image details" });
  await details.getByLabel("Alt text (English)").fill(`A technician repairing an AC ${RAND}`);
  await details.getByLabel("Alt text (Hindi)").fill("AC ठीक करता टेक्नीशियन");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(details.getByRole("status")).toHaveText("Saved.");
  await details.getByRole("button", { name: "Close" }).click();

  await page.getByRole("navigation", { name: "Website" }).filter({ visible: true }).getByRole("link", { name: "Hero slides" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/website\/slides$/);
  await expect(page.getByText("No slides yet.", { exact: false }).filter({ visible: true })).toBeVisible();

  // A slide that starts in an hour: listed Scheduled, not on the home page.
  await page.getByRole("button", { name: "New slide" }).filter({ visible: true }).click();
  let form = page.getByTestId("slide-form").filter({ visible: true });
  await form.getByLabel("Title · English", { exact: true }).fill(FIRST);
  await form.getByLabel("Title · हिंदी", { exact: true }).fill(`उसी दिन AC रिपेयर ${RAND}`);
  await form.getByLabel("Subtitle (optional) · English", { exact: true }).fill("{{warranty_days}}-day warranty on every repair");
  await form.getByLabel("Subtitle (optional) · हिंदी", { exact: true }).fill("हर रिपेयर पर {{warranty_days}} दिन की वारंटी");
  await form.getByLabel("Button label · English", { exact: true }).fill("Book AC repair");
  await form.getByLabel("Button label · हिंदी", { exact: true }).fill("AC रिपेयर बुक करें");
  await form.getByLabel("Button link (optional)", { exact: true }).fill("/services/ac-repair");
  await form.getByLabel("Desktop image", { exact: true }).selectOption(desktop);
  await expect(form).toContainText(`Alt text: A technician repairing an AC ${RAND}`);
  await form.getByLabel("Phone image (optional)", { exact: true }).selectOption(phone);
  await expect(form.getByTestId("slide-previews")).toContainText(/\d+-day warranty on every repair/);
  await form.getByLabel("Starts (India time)", { exact: true }).fill(ist(Date.now() + 60 * MIN));
  await form.getByLabel("Live on the website", { exact: true }).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();
  const first = page.getByTestId(/^slide-row-/).filter({ visible: true }).filter({ hasText: FIRST });
  await expect(first).toContainText("Scheduled");

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/en");
  await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(visitor.getByTestId("hero-slides")).toHaveCount(0);

  // Start it now: it replaces the hero text.
  await first.getByRole("button", { name: `Edit: ${FIRST}` }).click();
  form = page.getByTestId("slide-form").filter({ visible: true });
  await form.getByLabel("Starts (India time)", { exact: true }).fill("");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();
  await expect(first).toContainText("Live");
  await eventually(visitor, "/en", async () => {
    expect(await homeTitles(visitor)).toEqual([FIRST]);
  });
  const slide = visitor.getByTestId("hero-slide").first();
  await expect(slide.getByRole("img", { name: `A technician repairing an AC ${RAND}` })).toHaveAttribute("fetchpriority", "high");
  await expect(slide.locator("source")).toHaveAttribute("srcset", `/api/files/${phone}`);
  await expect(slide.getByRole("link", { name: "Book AC repair" })).toHaveAttribute("href", "/en/services/ac-repair");
  await expect(visitor.getByRole("button", { name: "Pause slides" })).toHaveCount(0); // one slide: no controls
  await visitor.goto("/hi");
  await expect(visitor.getByTestId("hero-slide").first()).toContainText(`उसी दिन AC रिपेयर ${RAND}`);

  // A second slide, then reorder: Move up puts it first, dragging puts it back.
  await page.getByRole("button", { name: "New slide" }).filter({ visible: true }).click();
  form = page.getByTestId("slide-form").filter({ visible: true });
  await form.getByLabel("Title · English", { exact: true }).fill(SECOND);
  await form.getByLabel("Title · हिंदी", { exact: true }).fill(`गीज़र जाँच ${RAND}`);
  await form.getByLabel("Button label · English", { exact: true }).fill("Book geyser service");
  await form.getByLabel("Button label · हिंदी", { exact: true }).fill("गीज़र सर्विस बुक करें");
  await form.getByLabel("Desktop image", { exact: true }).selectOption(desktop);
  await form.getByLabel("Live on the website", { exact: true }).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").filter({ visible: true })).toBeVisible();
  const rows = page.getByRole("list", { name: "Hero slides, in order" }).filter({ visible: true }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await eventually(visitor, "/en", async () => {
    expect(await homeTitles(visitor)).toEqual([FIRST, SECOND]);
  });

  await page.getByRole("button", { name: `Move up: ${SECOND}` }).filter({ visible: true }).click();
  await expect(page.getByText("Order saved.").filter({ visible: true })).toBeVisible();
  await expect(rows.first()).toContainText(SECOND);
  await eventually(visitor, "/en", async () => {
    expect(await homeTitles(visitor)).toEqual([SECOND, FIRST]);
  });
  await expect(visitor.getByRole("button", { name: "Pause slides" })).toBeVisible();

  await page.reload();
  await rows.filter({ hasText: FIRST }).dragTo(rows.filter({ hasText: SECOND }));
  await expect(page.getByText("Order saved.").filter({ visible: true })).toBeVisible();
  await expect(rows.first()).toContainText(FIRST);
  await page.reload();
  await expect(rows.first()).toContainText(FIRST);
  await eventually(visitor, "/en", async () => {
    expect(await homeTitles(visitor)).toEqual([FIRST, SECOND]);
  });

  // The media library names the slide as a use.
  await page.goto("/en/admin/website/media");
  await expect(page.locator(`[data-media="${desktop}"]`).filter({ visible: true })).toContainText(`Hero slide: ${FIRST}`);
});

type Entry = { time: number; loaded: number; slide: string | null; tag: string };

/** LCP of a cold visit to the home page under 4× CPU and a 10 Mbit/s, 40 ms network. */
async function lcp(browser: Browser, options: Parameters<Browser["newContext"]>[0]) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { __lcp: Entry[] };
    w.__lcp = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { element: Element | null; loadTime: number })[]) {
        w.__lcp.push({ time: entry.startTime, loaded: entry.loadTime, slide: entry.element?.closest("[data-slide]")?.getAttribute("data-slide") ?? null, tag: entry.element?.tagName ?? "" });
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto("/en", { waitUntil: "load" });
  await page.waitForTimeout(1_000);
  const entries = await page.evaluate(() => (window as unknown as { __lcp: Entry[] }).__lcp);
  const fcp = await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1);
  const firstSlide = await page.getByTestId("hero-slide").first().getAttribute("data-slide");
  await context.close();
  return { last: entries.at(-1)!, fcp, firstSlide };
}

test("home LCP stays ≤ 2.0 s with slides, on desktop and phone", async ({ browser }) => {
  test.setTimeout(120_000);
  // Warm the server's cache first (real visitors hit a warm page).
  const warm = await (await browser.newContext()).newPage();
  await eventually(warm, "/en", async () => {
    expect(await homeTitles(warm)).toEqual([FIRST, SECOND]);
  });

  for (const [name, options] of [
    ["desktop", { ...devices["Desktop Chrome"] }],
    ["phone", { ...devices["Pixel 7"] }],
  ] as const) {
    const { last, fcp, firstSlide } = await lcp(browser, options);
    console.info(`[lcp] ${name}: ${Math.round(last.time)} ms on <${last.tag}> (image loaded ${Math.round(last.loaded)} ms, first paint ${Math.round(fcp)} ms)`);
    expect(last.slide, name).toBe(firstSlide);
    // The slide's image is found in the HTML and in by the first paint: it never holds the page back.
    // 50 ms of slack: on a busy CI runner the two can land a frame apart (AC-T17's run: 277.5 vs 272 ms).
    expect(last.loaded, name).toBeLessThanOrEqual(fcp + 50);
    expect(last.time, name).toBeLessThanOrEqual(2_000);
  }
});
