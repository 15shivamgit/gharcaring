import { expect, test, type Page } from "@playwright/test";

// P8-T16 (ADR-038): e-mail, WhatsApp and Google sign-in, and the split layout. Test-OTP mode
// (playwright.config.ts): AUTH_TEST_EMAILS=*@e2e.gharcare.test and the +9199999* numbers get the
// fixed code, nothing is sent; the Google client is made up and the test stops at Google's URL.
const TEST_OTP = "123456";
const NEXT = "%2Fen%2Fservices%2Fac-repair";

function randomTestNumber(): string {
  return `99999${String(Math.floor(Math.random() * 100_000)).padStart(5, "0")}`;
}

function randomTestEmail(): string {
  return `e2e-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}@e2e.gharcare.test`;
}

async function signInByEmail(page: Page, email: string) {
  await page.goto(`/en/login?next=${NEXT}`);
  await expect(page.getByRole("button", { name: "Send OTP" })).toBeEnabled();
  await page.getByRole("tab", { name: "Email" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/login/verify\\?next=${NEXT}$`));
  await expect(page.getByText(`We sent a 6-digit code to ${email}`)).toBeVisible();
  await page.getByLabel("6-digit OTP").fill(TEST_OTP);
}

test.describe("sign-in methods (P8-T16)", () => {
  test("e-mail → add a mobile number → the same e-mail signs in to that account next time", async ({ page, context }) => {
    const email = randomTestEmail();
    const phone = randomTestNumber();

    await signInByEmail(page, email);
    // The e-mail alone is not an account yet: the number is (ADR-038).
    await expect(page).toHaveURL(new RegExp(`/en/login/phone\\?next=${NEXT}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add your mobile number");
    await expect(page.getByTestId("pending-identity")).toContainText(email);
    // Pages of the app still treat this visitor as signed out.
    await page.goto("/en/login");
    await expect(page).toHaveURL(/\/en\/login\/phone$/);

    await page.getByLabel("Mobile number").fill(phone);
    await page.getByRole("button", { name: "Send OTP" }).click();
    await expect(page).toHaveURL(/\/en\/login\/verify/);
    await page.getByLabel("6-digit OTP").fill(TEST_OTP);
    await expect(page).toHaveURL(/\/en\/login\/role$/);

    // Signed out, the e-mail now opens the account with that number: no add-number step.
    await context.clearCookies();
    await signInByEmail(page, email);
    await expect(page).toHaveURL(new RegExp(`/en/login/profile\\?next=${NEXT}$`));
  });

  test("“Use another account” leaves the add-number step", async ({ page }) => {
    await signInByEmail(page, randomTestEmail());
    await expect(page).toHaveURL(/\/en\/login\/phone/);
    await page.getByRole("button", { name: "Use another account" }).click();
    await expect(page).toHaveURL(/\/en\/login$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Log in or sign up");
  });

  test("an invalid e-mail is refused in the browser", async ({ page }) => {
    await page.goto("/en/login");
    await expect(page.getByRole("button", { name: "Send OTP" })).toBeEnabled();
    await page.getByRole("tab", { name: "Email" }).click();
    await page.getByLabel("Email address").fill("not-an-email");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.locator("form").getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/en\/login$/);
  });

  test("WhatsApp OTP signs in a new number", async ({ page }) => {
    const phone = randomTestNumber();
    await page.goto("/en/login");
    await expect(page.getByRole("button", { name: "Send OTP" })).toBeEnabled();
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByRole("button", { name: "WhatsApp OTP" }).click();
    await expect(page).toHaveURL(/\/en\/login\/verify$/);
    await expect(page.getByText(`We sent a 6-digit code on WhatsApp to +91 ${phone.slice(0, 5)} ${phone.slice(5)}`)).toBeVisible();
    await page.getByLabel("6-digit OTP").fill(TEST_OTP);
    await expect(page).toHaveURL(/\/en\/login\/role$/);
  });

  test("Continue with Google goes to Google's consent page; a cancelled sign-in says so", async ({ page }) => {
    let consent: URL | null = null;
    await page.route("https://accounts.google.com/**", async (route) => {
      consent = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Google</title>" });
    });
    await page.goto(`/en/login?next=${NEXT}`);
    await expect(page.getByRole("button", { name: "Send OTP" })).toBeEnabled();
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect.poll(() => consent?.hostname).toBe("accounts.google.com");
    const url = consent as unknown as URL;
    expect(url.searchParams.get("client_id")).toBe("e2e-google-client.apps.googleusercontent.com");
    expect(url.searchParams.get("redirect_uri")).toMatch(/\/api\/auth\/callback\/google$/);
    expect(url.searchParams.get("prompt")).toBe("select_account");

    await page.goto(`/en/login?next=${NEXT}&error=access_denied`);
    await expect(page.getByRole("alert").filter({ hasText: /Google/ })).toBeVisible();
  });

  test("Back to home, and the layout on desktop, tablet and phone", async ({ page }) => {
    for (const [width, height] of [
      [1366, 768],
      [1024, 768],
      [768, 1024],
      [360, 740],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/en/login");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByTestId("login-trust")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
      // From 1024 px the trust panel sits left of the form; below it, under the form.
      const form = await page.getByRole("heading", { level: 1 }).boundingBox();
      const trust = await page.getByTestId("login-trust").boundingBox();
      if (width >= 1024) expect(trust!.x + trust!.width).toBeLessThanOrEqual(form!.x);
      else expect(trust!.y).toBeGreaterThan(form!.y);
    }
    await page.getByTestId("login-back-home").click();
    await expect(page).toHaveURL(/\/en\/?$/);
  });
});
