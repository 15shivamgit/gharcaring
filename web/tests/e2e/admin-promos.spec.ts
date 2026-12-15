import { devices, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { customerWithAddress, loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T22 (09 §7.12–7.13): the announcement bar, popups and tracking tags. A content editor sets a
 * bar line, a popup for website visitors, one for Begusarai customers and the three tag IDs. A
 * visitor sees the bar and a cookie banner; nothing goes to a third party before they choose; the
 * popup waits for its trigger and the banner, and never shows on login, tracking, booking or
 * partner screens; after Accept the tags load. On the home page (throttled) CLS stays 0, none of
 * these is the LCP element, and the first-load JS stays within the public budget (NFR-P-03).
 *
 * Its own Playwright project after "theme" ("promos"): the bar, the popup and the cookie banner
 * show on every page. What was there before is put back at the end.
 */

test.describe.configure({ mode: "serial" });

const RAND = Math.random().toString(36).slice(2, 8);
const LINE = `Winter offer ${RAND}`;
const VISITOR_POPUP = `Geyser check ${RAND}`;
const CUSTOMER_POPUP = `For Begusarai ${RAND}`;
const IDS = { ga4: "G-E2ETEST1", metaPixel: "1234567890123", googleAds: "AW-1234567" };
const THIRD_PARTY = /googletagmanager\.com|google-analytics\.com|connect\.facebook\.net|facebook\.com\/tr|doubleclick\.net/;
// NFR-P-03: the framework baseline (~189 KB gzip, ADR-026) + 25 KB for a public page.
const PUBLIC_JS_BUDGET = (189 + 25) * 1024;

type Row = Record<string, unknown>;
let savedPopups: Row[] = [];
let savedSettings: Row[] = [];
let editorPhone = "";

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
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Promo Editor", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Promo Editor"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, "content_editor", JSON.stringify(["Begusarai"])]);
  return phone;
}

/** Third-party requests made in a context; they are answered empty here, never sent out. */
async function watchThirdParty(context: BrowserContext): Promise<string[]> {
  const seen: string[] = [];
  await context.route(THIRD_PARTY, (route) => {
    seen.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
  });
  context.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && !THIRD_PARTY.test(request.url())) seen.push(request.url());
  });
  return seen;
}

/** A visitor who already turned the tags down (no cookie banner in the way). */
async function rejectedVisitor(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem("gc-consent", JSON.stringify({ choice: "denied", kinds: ["ga4", "ads", "pixel"], at: new Date().toISOString() })));
  return context;
}

const popupOf = (page: Page) => page.getByTestId("popup");

test.beforeAll(async () => {
  savedPopups = await queryDb<Row>("SELECT * FROM cms_popups");
  savedSettings = await queryDb<Row>("SELECT * FROM cms_settings WHERE `key` IN ('announcement', 'tracking')");
  await queryDb("DELETE FROM cms_popups");
  await queryDb("DELETE FROM cms_settings WHERE `key` IN ('announcement', 'tracking')");
});

test.afterAll(async ({ browser }) => {
  test.setTimeout(90_000);
  await queryDb("DELETE e FROM analytics_events e JOIN cms_popups p ON p.id = JSON_UNQUOTE(JSON_EXTRACT(e.props, '$.popup')) WHERE e.event = 'popup_clicked'");
  await queryDb("DELETE FROM cms_popups");
  await queryDb("DELETE FROM cms_settings WHERE `key` = 'announcement'");
  await reinsert("cms_popups", savedPopups);
  await reinsert("cms_settings", savedSettings.filter((r) => r.key === "announcement"));
  if (!editorPhone) {
    await queryDb("DELETE FROM cms_settings WHERE `key` = 'tracking'");
    await reinsert("cms_settings", savedSettings.filter((r) => r.key === "tracking"));
    return;
  }
  // The tag IDs go back through the admin: that save expires `cms:settings`, which the bar's,
  // the popups' and the settings' caches all carry, so no page keeps this run's bar, popup or banner.
  const before = (savedSettings.find((r) => r.key === "tracking")?.value ?? {}) as Partial<typeof IDS> | string;
  const ids = { ga4: "", metaPixel: "", googleAds: "", ...(typeof before === "string" ? (JSON.parse(before) as Partial<typeof IDS>) : before) };
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, editorPhone, "/en/admin/website/settings");
  await page.getByRole("textbox", { name: "GA4 measurement ID", exact: true }).filter({ visible: true }).fill(ids.ga4);
  await page.getByRole("textbox", { name: "Meta Pixel ID", exact: true }).filter({ visible: true }).fill(ids.metaPixel);
  await page.getByRole("textbox", { name: "Google Ads ID", exact: true }).filter({ visible: true }).fill(ids.googleAds);
  await page.getByRole("button", { name: "Save and publish" }).filter({ visible: true }).click();
  await expect(page.getByText(/^Saved\. The website shows it on the next visit\.$|^Nothing changed\.$/).filter({ visible: true })).toBeVisible();
  await context.close();
});

test("the editor sets a bar line, two popups and the tag IDs", async ({ page }) => {
  test.setTimeout(180_000);
  editorPhone = await contentEditor();
  await loginWithTestOtp(page, editorPhone, "/en/admin/website/banners/announcement");

  // Announcement bar: one own line, saved live at once.
  await page.getByRole("link", { name: "Announcement bar" }).filter({ visible: true }).first().waitFor();
  await page.getByRole("button", { name: "Add a line" }).filter({ visible: true }).click();
  await page.getByRole("textbox", { name: "Line 1 · English", exact: true }).filter({ visible: true }).fill(LINE);
  await page.getByRole("textbox", { name: "Line 1 · हिंदी", exact: true }).filter({ visible: true }).fill(`सर्दी ऑफ़र ${RAND}`);
  await expect(page.getByTestId("announcement-preview-en").filter({ visible: true })).toContainText(LINE);
  await page.getByRole("button", { name: "Save and publish" }).filter({ visible: true }).click();
  await expect(page.getByText("Saved. The website shows the new bar now.").filter({ visible: true })).toBeVisible();

  // Popups: one for every website visitor, one for Begusarai customers.
  await page.goto("/en/admin/website/banners/popups");
  const newPopup = async (fill: (form: ReturnType<Page["getByTestId"]>) => Promise<void>) => {
    await page.getByRole("button", { name: "New popup" }).filter({ visible: true }).click();
    const form = page.getByTestId("popup-form").filter({ visible: true });
    await fill(form);
    await form.getByLabel("Live on the website / app").check();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.", { exact: true }).filter({ visible: true })).toBeVisible();
  };
  await newPopup(async (form) => {
    await form.getByRole("textbox", { name: "Title · English", exact: true }).fill(VISITOR_POPUP);
    await form.getByRole("textbox", { name: "Title · हिंदी", exact: true }).fill(`गीज़र जाँच ${RAND}`);
    await form.getByRole("textbox", { name: "Text · English", exact: true }).fill("Get your geyser checked before the cold sets in.");
    await form.getByRole("textbox", { name: "Text · हिंदी", exact: true }).fill("ठंड से पहले गीज़र की जाँच करवाएँ।");
    await form.getByRole("textbox", { name: "Button label · English", exact: true }).fill("Book now");
    await form.getByRole("textbox", { name: "Button label · हिंदी", exact: true }).fill("अभी बुक करें");
    await form.getByRole("textbox", { name: "Button link (optional)", exact: true }).fill("/services/geyser-repair");
  });
  await newPopup(async (form) => {
    await form.getByRole("radio", { name: /Customers \(app home\)/ }).check();
    await form.getByRole("checkbox", { name: "Begusarai" }).check();
    await form.getByRole("textbox", { name: "Title · English", exact: true }).fill(CUSTOMER_POPUP);
    await form.getByRole("textbox", { name: "Title · हिंदी", exact: true }).fill(`बेगूसराय के लिए ${RAND}`);
    await form.getByRole("textbox", { name: "Text · English", exact: true }).fill("A free filter clean with every AC service this week.");
    await form.getByRole("textbox", { name: "Text · हिंदी", exact: true }).fill("इस हफ़्ते हर AC सर्विस के साथ फ़िल्टर की सफ़ाई मुफ़्त।");
  });
  const live = page.getByRole("region", { name: "Live" }).filter({ visible: true });
  await expect(live).toContainText(VISITOR_POPUP);
  await expect(live).toContainText(CUSTOMER_POPUP);

  // The tag IDs (Site settings → Tracking).
  await page.goto("/en/admin/website/settings");
  await page.getByRole("textbox", { name: "GA4 measurement ID", exact: true }).filter({ visible: true }).fill(IDS.ga4.toLowerCase());
  await page.getByRole("textbox", { name: "Meta Pixel ID", exact: true }).filter({ visible: true }).fill(IDS.metaPixel);
  await page.getByRole("textbox", { name: "Google Ads ID", exact: true }).filter({ visible: true }).fill(IDS.googleAds);
  await page.getByRole("button", { name: "Save and publish" }).filter({ visible: true }).click();
  await expect(page.getByText("Saved. The website shows it on the next visit.").filter({ visible: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "GA4 measurement ID", exact: true }).filter({ visible: true })).toHaveValue(IDS.ga4);
});

test("a visitor: the bar, no third party before consent, the popup after its trigger and the banner", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const thirdParty = await watchThirdParty(context);
  const page = await context.newPage();
  const scripts: string[] = [];
  page.on("response", async (response) => {
    if (response.request().resourceType() !== "script") return;
    const body = await response.text().catch(() => "");
    scripts.push(body);
  });
  await page.goto("/en");

  const bar = page.getByRole("region", { name: "Announcements" });
  await expect(bar).toContainText(LINE);
  const banner = page.getByTestId("consent-banner");
  await expect(banner).toBeVisible();
  await expect(banner.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/en/privacy");

  // Past the 10 s trigger, the popup still waits while the cookie banner asks; its code isn't loaded.
  await page.waitForTimeout(11_000);
  await expect(popupOf(page)).toHaveCount(0);
  expect(scripts.some((s) => s.includes("popup-title"))).toBe(false);
  expect(thirdParty).toEqual([]);

  await banner.getByRole("button", { name: "Reject" }).click();
  await expect(banner).toHaveCount(0);
  const popup = popupOf(page);
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("heading", { name: VISITOR_POPUP })).toBeVisible();
  expect(scripts.some((s) => s.includes("popup-title"))).toBe(true);
  // Its button is counted and leads to the service.
  await popup.getByRole("link", { name: "Book now" }).click();
  await expect(page).toHaveURL(/\/en\/services\/geyser-repair$/);
  await expect(popupOf(page).filter({ visible: true })).toHaveCount(0);
  await expect
    .poll(async () => (await queryDb<{ n: number }>("SELECT COUNT(*) AS n FROM analytics_events e JOIN cms_popups p ON p.id = JSON_UNQUOTE(JSON_EXTRACT(e.props, '$.popup')) WHERE e.event = 'popup_clicked' AND p.title_en = ?", [VISITOR_POPUP]))[0]!.n)
    .toBeGreaterThan(0);

  // Once per device; turned down = nothing third-party, even later.
  await page.goto("/en/faq");
  await page.waitForTimeout(11_000);
  await expect(popupOf(page)).toHaveCount(0);
  expect(thirdParty).toEqual([]);

  // Footer "Cookie choices" asks again.
  await page.getByTestId("cookie-choices").filter({ visible: true }).click();
  await expect(page.getByTestId("consent-banner")).toBeVisible();
  await context.close();
});

test("never on login, tracking or partner screens — also when the visitor moves there", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await rejectedVisitor(browser);
  const pages = await Promise.all(["/en/track", "/en/login", "/en/partner", "/en"].map(async (path) => {
    const page = await context.newPage();
    await page.goto(path);
    return page;
  }));
  const moved = pages[3]!;
  // From the home page (the popup waiting) to the login screen in the app.
  await moved.locator('header a[href="/en/login"]').filter({ visible: true }).first().click();
  await expect(moved).toHaveURL(/\/en\/login/);
  await pages[0]!.waitForTimeout(11_000);
  for (const page of pages) await expect(popupOf(page).filter({ visible: true }), page.url()).toHaveCount(0);
  await context.close();
});

test("a Begusarai customer: the popup on the app's home only, never on booking", async ({ browser }) => {
  test.setTimeout(150_000);
  // Signing up with the cookie question already answered (the banner covers the form's last button
  // until a choice is made); then it is asked afresh on the app's home.
  const context = await browser.newContext();
  await context.addInitScript(() => {
    if (!localStorage.getItem("e2e-ask")) localStorage.setItem("gc-consent", JSON.stringify({ choice: "denied", kinds: ["ga4", "ads", "pixel"], at: new Date().toISOString() }));
  });
  const page = await context.newPage();
  await customerWithAddress(page);
  await page.evaluate(() => {
    localStorage.setItem("e2e-ask", "1");
    localStorage.removeItem("gc-consent");
  });
  await page.goto("/en/app");
  // The app asks about cookies too; the popup waits for the answer.
  await page.getByTestId("consent-banner").getByRole("button", { name: "Reject" }).click();
  const booking = await context.newPage();
  await booking.goto("/en/app/book/ac-repair");
  await expect(popupOf(page).getByRole("heading", { name: CUSTOMER_POPUP })).toBeVisible({ timeout: 15_000 });
  await expect(popupOf(page)).not.toContainText(VISITOR_POPUP);
  await expect(popupOf(booking)).toHaveCount(0);
  await context.close();
});

test("after Accept the tags load; the choice is remembered", async ({ browser }) => {
  const context = await browser.newContext();
  const thirdParty = await watchThirdParty(context);
  const page = await context.newPage();
  await page.goto("/en/faq");
  await page.getByTestId("consent-banner").getByRole("button", { name: "Accept" }).click();
  await expect.poll(() => thirdParty.some((u) => u.includes(`googletagmanager.com/gtag/js?id=${IDS.ga4}`))).toBe(true);
  await expect.poll(() => thirdParty.some((u) => u.includes("connect.facebook.net/en_US/fbevents.js"))).toBe(true);
  // Only these two script hosts were asked for; nothing else went out.
  expect(thirdParty.every((u) => /googletagmanager\.com|connect\.facebook\.net/.test(u))).toBe(true);
  await page.reload();
  await expect(page.getByRole("region", { name: "Announcements" })).toContainText(LINE);
  await expect(page.getByTestId("consent-banner")).toHaveCount(0);
  await context.close();
});

type Shift = { value: number; hadRecentInput: boolean };

test("home: CLS 0 with the bar and the cookie banner, LCP unchanged (throttled), first-load JS within budget", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  for (const [name, options] of [
    ["desktop", { ...devices["Desktop Chrome"] }],
    ["phone", { ...devices["Pixel 7"] }],
  ] as const) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: Shift[]; __lcp: number; __lcpEl: string; __lcpOurs: boolean };
      w.__cls = [];
      w.__lcp = 0;
      w.__lcpEl = "";
      w.__lcpOurs = false;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) w.__cls.push(entry as unknown as Shift);
      }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { element: Element | null })[]) {
          w.__lcp = entry.startTime;
          w.__lcpEl = entry.element ? `${entry.element.tagName} ${(entry.element.textContent ?? "").slice(0, 40)}` : "";
          w.__lcpOurs = !!entry.element?.closest('[data-testid="consent-banner"], [data-testid="popup"], section[aria-label="Announcements"]');
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    const sizes = new Map<string, number>();
    page.on("response", async (response) => {
      if (response.request().resourceType() !== "script") return;
      const body = await response.body().catch(() => null);
      if (body) sizes.set(response.url(), gzipSync(body).length);
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto("/en", { waitUntil: "load" });
    await expect(page.getByTestId("consent-banner")).toBeVisible();
    await page.waitForTimeout(2_000);
    const { cls, lcp, lcpEl, lcpOurs, fcp } = await page.evaluate(() => {
      const w = window as unknown as { __cls: Shift[]; __lcp: number; __lcpEl: string; __lcpOurs: boolean };
      return {
        cls: w.__cls.filter((s) => !s.hadRecentInput).reduce((sum, s) => sum + s.value, 0),
        lcp: w.__lcp,
        lcpEl: w.__lcpEl,
        lcpOurs: w.__lcpOurs,
        fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1,
      };
    });
    const js = [...sizes.values()].reduce((s, n) => s + n, 0);
    console.info(`[promos] ${name}: CLS ${cls.toFixed(4)}, LCP ${Math.round(lcp)} ms on <${lcpEl}> (first paint ${Math.round(fcp)} ms), first-load JS ${Math.round(js / 1024)} KB gzip in ${sizes.size} scripts`);
    testInfo.annotations.push({ type: `home ${name}`, description: `CLS ${cls.toFixed(4)}, LCP ${Math.round(lcp)} ms, JS ${Math.round(js / 1024)} KB` });
    expect(cls, name).toBe(0);
    // The absolute time depends on the machine (admin-hero-slides holds the ≤ 2.0 s check); here the
    // bar, the cookie banner and the popup are never the largest paint (the page's own content is).
    expect(lcp, name).toBeGreaterThan(0);
    expect(lcpOurs, `${name}: LCP on <${lcpEl}>`).toBe(false);
    expect(js, name).toBeLessThanOrEqual(PUBLIC_JS_BUDGET);
    await context.close();
  }
});
