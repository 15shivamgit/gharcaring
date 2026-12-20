import { expect, test, type Page } from "@playwright/test";

// Needs MySQL (`pnpm db:up`). The web server runs with AUTH_TEST_OTP=123456 and
// AUTH_TEST_PHONES=+9199999* (playwright.config.ts), so no SMS is sent.
const TEST_OTP = "123456";

function randomTestNumber(): string {
  return `99999${String(Math.floor(Math.random() * 100_000)).padStart(5, "0")}`;
}

async function requestOtp(page: Page, tenDigits: string, locale = "en") {
  await page.goto(`/${locale}/login?next=%2F${locale}%2Fservices%2Fac-repair`);
  await page.getByLabel(locale === "en" ? "Mobile number" : "मोबाइल नंबर").fill(tenDigits);
  await page.getByRole("button", { name: locale === "en" ? "Send OTP" : "OTP भेजें" }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/login/verify\\?next=`));
}

test.describe("login (P1-T03)", () => {
  test("rejects an invalid number without calling the server", async ({ page }) => {
    await page.goto("/en/login");
    await page.getByLabel("Mobile number").fill("12345");
    await page.getByRole("button", { name: "Send OTP" }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText("valid 10-digit mobile number");
    await expect(page).toHaveURL(/\/en\/login$/);
  });

  test("wrong OTP shows an error; the test OTP logs in and keeps ?next=", async ({ page, context }) => {
    const phone = randomTestNumber();
    await requestOtp(page, phone);
    await expect(page.getByText(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`)).toBeVisible();
    await expect(page.getByText(/Resend OTP in \d+s/)).toBeVisible();

    await page.getByLabel("6-digit OTP").fill("000000");
    await expect(page.locator("form").getByRole("alert")).toContainText("OTP is wrong");

    await page.getByLabel("6-digit OTP").fill(TEST_OTP);
    // Came from a service page → customer is set automatically (P1-T04); next is preserved.
    await expect(page).toHaveURL(/\/en\/login\/profile\?next=%2Fen%2Fservices%2Fac-repair$/);
    const cookies = await context.cookies();
    expect(cookies.some((c) => c.name.endsWith("gharcare.session_token") && c.httpOnly)).toBe(true);
  });

  test("works in Hindi, by keyboard only", async ({ page }) => {
    const phone = randomTestNumber();
    await page.goto("/hi/login");
    // Like a real user, wait until the page is ready (the button is disabled until hydration).
    await expect(page.getByRole("button", { name: "OTP भेजें" })).toBeEnabled();
    // The number field has focus on load; type and press Enter.
    await page.keyboard.type(phone);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/hi\/login\/verify$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("OTP डालें");
    await page.keyboard.type(TEST_OTP); // OTP field is focused; 6 digits auto-submit
    await expect(page).toHaveURL(/\/hi\/login\/role$/);
  });

  test("change number returns to step 1 with the number prefilled", async ({ page }) => {
    const phone = randomTestNumber();
    await requestOtp(page, phone);
    await page.getByRole("button", { name: "Change number" }).click();
    await expect(page).toHaveURL(/\/en\/login\?next=/);
    await expect(page.getByLabel("Mobile number")).toHaveValue(phone);
  });

  test("fits a 360 px screen without horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/en/login");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("login before the page script has loaded", () => {
  // Same as pressing Enter on a slow phone before hydration: the app's script files never arrive, so
  // React never starts. The page's small inline scripts still run, as on a phone (they show the
  // sign-in methods streamed in after the first bytes, P8-T16).
  test.beforeEach(async ({ page }) => {
    await page.route("**/_next/static/chunks/**", (route) => route.abort());
  });

  test("Enter never submits the number natively (it must not land in the URL)", async ({ page }) => {
    await page.goto("/en/login");
    await expect(page.getByRole("button", { name: "Send OTP" })).toBeDisabled();
    const phone = randomTestNumber();
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByLabel("Mobile number").press("Enter");
    await page.waitForTimeout(500); // a native submit would have navigated by now
    expect(page.url()).not.toContain(phone);
    await expect(page).toHaveURL(/\/en\/login$/);
    await expect(page.getByLabel("Mobile number")).toHaveValue(phone);
  });
});
