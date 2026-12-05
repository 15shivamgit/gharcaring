import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, completeProfile, loginWithTestOtp, queryDb, randomTestNumber, seedBooking } from "./helpers";

/*
 * P3-T12 (FR-M-17, ADR-011): the partner app asks a new technician for the language once, then
 * opens in it — also through the installed app's start URL `/partner` — and it can be changed in
 * Profile. "GharCare Partner" has its own manifest, icons and install prompt. Partner screens
 * survive large text (Android font scaling) without sideways scrolling.
 */

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

async function newTechnician(page: Page, name: string) {
  const phone = randomTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, name);
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  return row!.id;
}

const chosen = async (id: string) =>
  (await queryDb<{ preferred_locale: string; chosen: number }>("SELECT preferred_locale, locale_chosen_at IS NOT NULL AS chosen FROM profiles WHERE id = ?", [id]))[0];

test("first launch asks for the language once; the app then opens in it, and Profile can change it", async ({ page, context }) => {
  test.slow();
  const id = await newTechnician(page, "Ramesh Kumar");

  // The picker: full screen, both languages, two big buttons.
  await expect(page).toHaveURL(/\/en\/partner\/language$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/भाषा चुनें\s*Choose language/);
  await expect(page.getByRole("navigation")).toHaveCount(0); // no top bar toggle, no bottom nav
  await expect(page.getByTestId("install-prompt")).toHaveCount(0);
  expect(await chosen(id)).toEqual({ preferred_locale: "en", chosen: 0 });
  // Every partner screen sends you here until you choose.
  await page.goto("/en/partner/onboarding");
  await expect(page).toHaveURL(/\/en\/partner\/language$/);

  await page.getByTestId("language-hi").click();
  await expect(page).toHaveURL(/\/hi\/partner\/onboarding\/personal$/); // a draft application → registration
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("आपके बारे में");
  expect(await chosen(id)).toEqual({ preferred_locale: "hi", chosen: 1 });
  expect((await context.cookies()).find((c) => c.name === "NEXT_LOCALE")?.value).toBe("hi");

  // Asked once; and the installed app's start URL opens the chosen language. (An /en page would
  // flip the cookie: the top-bar toggle keeps it in step with the language shown, P1-T06.)
  await page.goto("/hi/partner/language");
  await expect(page).toHaveURL(/\/hi\/partner\/onboarding\/personal$/);
  await page.goto("/partner");
  await expect(page).toHaveURL(/\/hi\/partner\/onboarding\/personal$/);

  // Approved later: Profile → English; the start URL follows.
  await queryDb("UPDATE mechanics SET status = 'approved', submitted_at = NOW(3), reviewed_at = NOW(3), base_city = 'Begusarai' WHERE id = ?", [id]);
  await page.goto("/hi/partner/profile");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/profile$/);
  await page.goto("/partner");
  await expect(page).toHaveURL(/\/en\/partner$/);
  await expect(page.getByRole("switch", { name: "Online" })).toBeVisible();
});

test("GharCare Partner: its own manifest, icons and install prompt", async ({ page, request }) => {
  test.slow();
  await approvedPartner(page);
  await page.goto("/hi/partner");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/hi/partner/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /\/icons\/partner-apple-180\.png/);

  for (const [lang, name] of [["en", "GharCare Partner"], ["hi", "GharCare पार्टनर"]]) {
    const manifest = await (await request.get(`/${lang}/partner/manifest.webmanifest`)).json();
    // One app for both languages; /partner goes to the saved language (ADR-011).
    expect(manifest).toMatchObject({ id: "/partner", start_url: "/partner", scope: "/", name, lang });
    expect(manifest.icons.map((i: { src: string }) => i.src)).toEqual([
      "/icons/partner-192.png",
      "/icons/partner-512.png",
      "/icons/partner-maskable-512.png",
    ]);
  }
  for (const icon of ["partner-192.png", "partner-512.png", "partner-maskable-512.png", "partner-apple-180.png"]) {
    const res = await request.get(`/icons/${icon}`);
    expect(res.ok(), icon).toBe(true);
    expect(res.headers()["content-type"]).toBe("image/png");
  }

  // Chromium reads the partner manifest on partner pages without errors.
  const cdp = await page.context().newCDPSession(page);
  const app = await cdp.send("Page.getAppManifest");
  expect(app.url).toMatch(/\/hi\/partner\/manifest\.webmanifest$/);
  expect(app.errors).toEqual([]);

  // When the browser offers the install, the prompt names the partner app.
  await expect(page.getByRole("switch", { name: "ऑनलाइन" })).toBeEnabled(); // hydrated
  await page.evaluate(() => {
    const e = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    window.dispatchEvent(e);
  });
  await expect(page.getByTestId("install-prompt")).toContainText("GharCare पार्टनर इंस्टॉल करें");
});

test("large text: partner screens don't scroll sideways at 130% and 200% text size", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page);
  const { id } = await seedBooking(browser);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [mechanicId, id],
  );
  // Android's font scale goes up to 200%; scaling the root font stands in for it (rem-based layout).
  for (const size of [130, 200]) {
    for (const path of ["/hi/partner", "/hi/partner/jobs", `/hi/partner/jobs/${id}`, "/hi/partner/profile", "/en/partner/jobs"]) {
      await page.goto(path);
      await page.addStyleTag({ content: `html { font-size: ${size}% !important; }` });
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      // Polled: parts of the page still streaming in may be wider for a moment.
      await expect.poll(overflow, { message: `${path} at ${size}%` }).toBeLessThanOrEqual(0);
    }
  }
});
