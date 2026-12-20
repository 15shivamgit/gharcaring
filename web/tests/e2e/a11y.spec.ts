import { expect, test, type Browser, type Page } from "@playwright/test";
import { axeIssues, describeIssues } from "./axe";
import { approvedPartner, bookAc, customerWithAddress, loginWithTestOtp, queryDb } from "./helpers";

/*
 * P8-T11 (guides/03 §10, NFR-U-*): no critical or serious axe issue on the key screens of every
 * app — website, customer app, partner app, admin console — in the project's viewport (phone and
 * desktop), plus Hindi and dark mode; and the checklist items a browser can check: skip link,
 * `lang`, a visible focus ring, keyboard-only login, 200 % zoom without sideways scrolling.
 * TalkBack is checked by hand (guides/06 §5).
 */

test.use({ bypassCSP: true }); // axe is injected as a script (tests/e2e/axe.ts)

const DEMO_ADMIN = "9999900001"; // super admin (seed --demo)

async function scanAll(page: Page, urls: string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const url of urls) {
    await page.goto(url);
    await expect(page.locator("main#main")).toBeVisible();
    const issues = await axeIssues(page);
    if (issues.length) problems.push(describeIssues(url, issues));
  }
  return problems;
}

/** A customer with a booking, and a partner it is assigned to (fresh test numbers). */
async function people(browser: Browser, colorScheme: "light" | "dark" = "light") {
  const customer = await (await browser.newContext({ colorScheme, bypassCSP: true })).newPage();
  await customerWithAddress(customer);
  const bookingId = await bookAc(customer);
  const partner = await (await browser.newContext({ colorScheme, bypassCSP: true })).newPage();
  const mechanicId = await approvedPartner(partner);
  await queryDb("UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, bookingId]);
  return { customer, partner, bookingId, mechanicId };
}

test("website, customer and partner screens have no serious axe issues", async ({ page, browser }) => {
  test.slow();
  const problems = await scanAll(page, ["/en", "/en/services/ac-repair", "/en/begusarai/ac-repair", "/en/contact", "/en/faq", "/en/become-a-partner", "/en/track", "/en/no-such-page", "/en/login"]);
  const { customer, partner, bookingId } = await people(browser);
  problems.push(
    ...(await scanAll(customer, ["/en/app", "/en/app/book/ac-repair", "/en/app/bookings", `/en/app/bookings/${bookingId}`, "/en/app/notifications", "/en/app/profile", "/en/app/addresses/new"])),
    ...(await scanAll(partner, ["/en/partner", "/en/partner/jobs", `/en/partner/jobs/${bookingId}`, "/en/partner/earnings", "/en/partner/profile"])),
  );
  expect(problems, problems.join("\n")).toEqual([]);
});

test("admin console screens have no serious axe issues", async ({ page }, testInfo) => {
  test.slow();
  await loginWithTestOtp(page, DEMO_ADMIN);
  const one = async (sql: string) => (await queryDb<{ id: string }>(sql))[0]?.id;
  const booking = await one("SELECT id FROM bookings ORDER BY created_at DESC LIMIT 1");
  const partner = await one("SELECT id FROM mechanics ORDER BY created_at DESC LIMIT 1");
  const customer = await one("SELECT customer_id AS id FROM bookings ORDER BY created_at DESC LIMIT 1");
  const service = await one("SELECT id FROM service_categories LIMIT 1");
  const urls =
    testInfo.project.name === "mobile"
      ? ["/en/admin", "/en/admin/bookings", `/en/admin/bookings/${booking}`, "/en/admin/dispatch"]
      : [
          "/en/admin",
          "/en/admin/bookings",
          `/en/admin/bookings/${booking}`,
          "/en/admin/bookings/new",
          "/en/admin/dispatch",
          "/en/admin/revisits",
          "/en/admin/reports/funnel",
          "/en/admin/reports/ops",
          "/en/admin/partners",
          `/en/admin/partners/${partner}`,
          "/en/admin/customers",
          `/en/admin/customers/${customer}`,
          "/en/admin/quality",
          "/en/admin/complaints",
          "/en/admin/leads",
          "/en/admin/payments",
          "/en/admin/payouts",
          "/en/admin/services",
          `/en/admin/services/${service}`,
          "/en/admin/areas",
          "/en/admin/website",
          "/en/admin/website/menus",
          "/en/admin/website/theme",
          "/en/admin/communication/broadcasts/new",
          "/en/admin/staff",
          "/en/admin/settings",
          "/en/admin/audit",
          "/en/admin/privacy",
          "/en/admin/health",
        ];
  const problems = await scanAll(page, urls);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("Hindi and dark mode have no serious axe issues", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the phone apps, once");
  test.slow();
  const visitor = await (await browser.newContext({ colorScheme: "dark", bypassCSP: true })).newPage();
  const problems = await scanAll(visitor, ["/hi", "/hi/services/ac-repair", "/hi/login"]);
  const { customer, partner, bookingId } = await people(browser, "dark");
  problems.push(
    ...(await scanAll(customer, ["/hi/app", "/hi/app/book/ac-repair", `/hi/app/bookings/${bookingId}`, "/hi/app/profile"])),
    ...(await scanAll(partner, ["/hi/partner", `/hi/partner/jobs/${bookingId}`, "/hi/partner/earnings"])),
  );
  const admin = await (await browser.newContext({ colorScheme: "dark", bypassCSP: true })).newPage();
  await loginWithTestOtp(admin, DEMO_ADMIN);
  problems.push(...(await scanAll(admin, ["/hi/admin", "/hi/admin/bookings", "/hi/admin/health"])));
  expect(problems, problems.join("\n")).toEqual([]);
});

test("checklist: skip link, lang, focus ring, keyboard-only login, 200 % zoom", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "keyboard and zoom on the desktop browser; once");
  test.slow();

  // `lang` follows the locale; the skip link is the first thing Tab reaches and jumps to <main>.
  // (Login is left out: it puts the cursor in the number field at once, so Tab goes on from there.)
  for (const [url, lang] of [["/en", "en"], ["/hi", "hi"], ["/en/faq", "en"]] as const) {
    await page.goto(url);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await page.keyboard.press("Tab");
    const skip = page.locator(":focus");
    await expect(skip).toHaveAttribute("href", "#main");
    await expect(skip).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  }

  // Every element Tab reaches shows a focus ring (outline or ring shadow).
  await page.goto("/en");
  const unringed: string[] = [];
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== "none" && s.boxShadow !== "");
      return { ring, what: `${el.tagName.toLowerCase()} "${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 30)}"` };
    });
    if (state && !state.ring) unringed.push(state.what);
  }
  expect(unringed, `no visible focus: ${unringed.join(", ")}`).toEqual([]);

  // Sign in with the keyboard alone: Tab to the number, type, Enter.
  await page.goto("/en/login");
  const phone = page.getByLabel("Mobile number");
  for (let i = 0; i < 40 && !(await phone.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press("Tab");
  await expect(phone).toBeFocused();
  await page.keyboard.type("9999912345");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/en\/login\/verify/);

  // 200 % zoom of a 1280 px window = a 640 px wide page: nothing scrolls sideways.
  const zoomed = await browser.newContext({ viewport: { width: 640, height: 450 }, bypassCSP: true });
  const z = await zoomed.newPage();
  const wide: string[] = [];
  const check = async (url: string) => {
    await z.goto(url);
    await expect(z.locator("main#main")).toBeVisible();
    const over = await z.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) wide.push(`${url} (+${over}px)`);
  };
  for (const url of ["/en", "/hi", "/en/services/ac-repair", "/en/login", "/en/faq"]) await check(url);
  await loginWithTestOtp(z, DEMO_ADMIN);
  for (const url of ["/en/admin", "/en/admin/bookings", "/en/admin/health"]) await check(url);
  expect(wide, `scrolls sideways at 200 %: ${wide.join(", ")}`).toEqual([]);
  await zoomed.close();
});
