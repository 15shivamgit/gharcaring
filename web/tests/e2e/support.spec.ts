import { expect, test } from "@playwright/test";
import { bookAc, bookingsOf, customerWithAddress, queryDb } from "./helpers";

/*
 * P2-T12: help sheet, FAQ and the floating WhatsApp button. The support number comes from
 * app_settings (set here straight in MySQL, then put back), so this needs the short public
 * settings cache of the e2e build (CATALOG_REVALIDATE_SECONDS, as in CI).
 */

const SUPPORT = "+919999911111"; // e2e-only number range
const KEYS = ["support_phone", "support_whatsapp"];

test("support number from app_settings: help sheet with the booking code, FAQ, WhatsApp button", async ({ page }, testInfo) => {
  test.skip(!process.env.CATALOG_REVALIDATE_SECONDS, "build without a short settings cache");
  test.skip(testInfo.project.name !== "desktop", "changes shared settings; run once");
  test.slow();

  const saved = await queryDb<{ key: string; value: unknown }>("SELECT `key`, value FROM app_settings WHERE `key` IN (?)", [KEYS]);
  const put = (key: string, value: string) =>
    queryDb("INSERT INTO app_settings (`key`, value) VALUES (?, CAST(? AS JSON)) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = UTC_TIMESTAMP(3)", [
      key,
      JSON.stringify(value),
    ]);
  try {
    await put("support_phone", SUPPORT);
    await put("support_whatsapp", ""); // WhatsApp uses the support phone

    // Public website: the floating button appears once the cached settings refresh.
    await expect(async () => {
      await page.goto("/en");
      await expect(page.getByTestId("whatsapp-fab")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
    const fab = new URL((await page.getByTestId("whatsapp-fab").getAttribute("href"))!);
    expect(fab.origin + fab.pathname).toBe("https://wa.me/919999911111");
    expect(fab.searchParams.get("text")).toContain("Namaste GharCare");
    await expect(page.getByTestId("whatsapp-fab")).toHaveAccessibleName("Chat with us on WhatsApp");

    // FAQ: live numbers from settings, answers open, contact buttons.
    await page.getByRole("contentinfo").getByRole("link", { name: "FAQ" }).click();
    await expect(page).toHaveURL(/\/en\/faq$/);
    await expect(page.getByRole("heading", { level: 1, name: "Common questions" })).toBeVisible();
    for (const h of ["Booking", "Prices and fees", "Start code (OTP)", "Cancelling", "Payment and warranty", "Safety"]) {
      await expect(page.getByRole("heading", { level: 2, name: h })).toBeVisible();
    }
    // The home page (with its own "Common questions") stays mounted, hidden, after the footer link.
    await page.getByText("Can I cancel a booking?").filter({ visible: true }).click();
    await expect(page.getByText(/a fee of ₹\d+ applies/).filter({ visible: true })).toBeVisible();
    // The FAQ is prerendered too: it may need one more load to pick up the new number.
    const call = page.getByRole("link", { name: /Call support · \+91 99999 11111/ });
    await expect(async () => {
      if (!(await call.isVisible())) await page.reload();
      await expect(call).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
    await expect(call).toHaveAttribute("href", `tel:${SUPPORT}`);
    await page.goto("/hi/faq");
    await expect(page.getByRole("heading", { level: 1, name: "आम सवाल" })).toBeVisible();

    // Customer booking: the help sheet calls the same number and the WhatsApp text has the code.
    const phone = await customerWithAddress(page);
    await bookAc(page);
    const code = (await bookingsOf(phone))[0]!.code;
    // Like the FAQ, a settings cache warmed by an earlier spec may answer once with the old (empty) number.
    const sheet = page.getByRole("dialog", { name: "Help & support" });
    await expect(async () => {
      if (await sheet.isVisible()) await page.reload();
      await page.getByRole("button", { name: "Help & support" }).click();
      await expect(sheet.getByRole("link", { name: /Call support/ })).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000, intervals: [1_000] });
    await expect(sheet.getByRole("link", { name: /Call support/ })).toHaveAttribute("href", `tel:${SUPPORT}`);
    const wa = new URL((await sheet.getByTestId("help-whatsapp").getAttribute("href"))!);
    expect(wa.pathname).toBe("/919999911111");
    expect(wa.searchParams.get("text")).toBe(`Namaste GharCare! I need help with my booking ${code}.`);
    await sheet.getByRole("link", { name: "Read common questions" }).click();
    await expect(page).toHaveURL(/\/en\/faq$/);

    // Profile has the same sheet (no booking code in the message).
    await page.goto("/en/app/profile");
    await page.getByRole("button", { name: "Help & support" }).click();
    const text = new URL((await page.getByRole("dialog", { name: "Help & support" }).getByTestId("help-whatsapp").getAttribute("href"))!).searchParams.get("text");
    expect(text).not.toContain(code);
  } finally {
    await queryDb("DELETE FROM app_settings WHERE `key` IN (?)", [KEYS]);
    for (const row of saved) {
      await queryDb("INSERT INTO app_settings (`key`, value) VALUES (?, CAST(? AS JSON))", [row.key, JSON.stringify(row.value)]);
    }
  }
});

test("on a phone, the profile's help sheet opens and links the FAQ", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout; the desktop run is the test above");
  await customerWithAddress(page);
  await page.goto("/en/app/profile");
  await page.getByRole("button", { name: "Help & support" }).click();
  const sheet = page.getByRole("dialog", { name: "Help & support" });
  await sheet.getByRole("link", { name: "Read common questions" }).click();
  await expect(page).toHaveURL(/\/en\/faq$/);
});
