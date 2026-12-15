import { expect, test } from "@playwright/test";
import { PRIVACY_CONSENT, loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * P8-T01 (guides/05 §5.2): the optional message choices — "Offers and tips" (customers) and
 * "Updates on WhatsApp" — unticked at sign-up, changeable any time in Profile. (On the re-consent
 * sheet: consent.spec.ts.)
 */

const OFFERS = "Send me offers and tips on WhatsApp and SMS";
const BOOKING_UPDATES = "Also send my booking updates on WhatsApp";
const JOB_UPDATES = "Also send my job updates on WhatsApp";

async function choicesOf(phone: string) {
  const [profile] = await queryDb<{ whatsapp_opt_in_at: Date | null }>("SELECT whatsapp_opt_in_at FROM profiles WHERE phone = ?", [`+91${phone}`]);
  const subscribers = await queryDb<{ source: string; unsubscribed_at: Date | null }>("SELECT source, unsubscribed_at FROM marketing_subscribers WHERE phone = ?", [`+91${phone}`]);
  return { whatsapp: profile!.whatsapp_opt_in_at !== null, subscribers };
}

test("a customer picks WhatsApp updates at sign-up and changes both choices in Profile", async ({ page }) => {
  test.setTimeout(120_000);
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I need a service/ }).click();
  await expect(page).toHaveURL(/\/en\/login\/profile$/);

  const choices = page.getByRole("group", { name: "Messages from GharCare" });
  await expect(choices).toContainText("Optional. You can change these any time in Profile.");
  await expect(choices.getByRole("checkbox", { name: OFFERS })).not.toBeChecked();
  await expect(choices.getByRole("checkbox", { name: BOOKING_UPDATES })).not.toBeChecked();

  await page.getByLabel("Full name").fill("Choices Customer");
  await choices.getByRole("checkbox", { name: BOOKING_UPDATES }).check();
  // A missing privacy tick keeps what they picked.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("tick the box");
  await expect(choices.getByRole("checkbox", { name: BOOKING_UPDATES })).toBeChecked();
  await page.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/en\/app$/);
  expect(await choicesOf(phone)).toEqual({ whatsapp: true, subscribers: [] });

  // Profile → Messages from GharCare: as saved; switch them round.
  await page.goto("/en/app/profile");
  const section = page.getByTestId("profile-message-choices").filter({ visible: true });
  const offers = section.getByRole("checkbox", { name: OFFERS });
  const updates = section.getByRole("checkbox", { name: BOOKING_UPDATES });
  await expect(updates).toBeChecked();
  await expect(offers).not.toBeChecked();
  const save = section.getByRole("button", { name: "Save choices" });
  await expect(save).toBeEnabled();
  await offers.check();
  await updates.uncheck();
  await save.click();
  await expect(section.getByText("Choices saved.")).toBeVisible();
  let saved = await choicesOf(phone);
  expect(saved.whatsapp).toBe(false);
  expect(saved.subscribers).toEqual([{ source: "app", unsubscribed_at: null }]);

  // After a reload the boxes show the stored choices; unticking offers unsubscribes.
  await page.reload();
  await expect(offers).toBeChecked();
  await expect(updates).not.toBeChecked();
  await expect(save).toBeEnabled();
  await offers.uncheck();
  await save.click();
  await expect(section.getByText("Choices saved.")).toBeVisible();
  saved = await choicesOf(phone);
  expect(saved.subscribers[0]!.unsubscribed_at).not.toBeNull();
});

test("a partner is asked only about WhatsApp job updates", async ({ page }) => {
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await expect(page).toHaveURL(/\/en\/login\/profile/);
  const choices = page.getByRole("group", { name: "Messages from GharCare" });
  await expect(choices.getByRole("checkbox", { name: JOB_UPDATES })).not.toBeChecked();
  await expect(choices.getByRole("checkbox", { name: OFFERS })).toHaveCount(0);
  await expect(choices).toContainText("Important messages about your jobs come by SMS and in the app either way.");
  await page.getByLabel("Full name").fill("Choices Partner");
  await choices.getByRole("checkbox", { name: JOB_UPDATES }).check();
  await page.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).not.toHaveURL(/\/login\/profile/);
  expect(await choicesOf(phone)).toEqual({ whatsapp: true, subscribers: [] });
});
