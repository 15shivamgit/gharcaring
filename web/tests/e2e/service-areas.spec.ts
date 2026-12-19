import { expect, test } from "@playwright/test";
import { customerWithAddress, loginWithTestOtp, queryDb } from "./helpers";

/*
 * P4-T05 (03 `service_areas` / `service_pincodes`, 06 §2, 08 widget, 09 §6.4): booking step 2 marks
 * an address outside every area and offers "Notify me"; staff add an area and import PIN codes;
 * the website's PIN check answers from that list and takes a "Notify me" lead for the rest.
 */

const DEMO_ADMIN = "9999900001";
// ~24 km from Begusarai's centre: outside the seed's 15 km circle.
const FAR = { lat: 25.2, lng: 86.25 };
// PINs no seed uses; this file removes them at the end.
const SERVED_PIN = "790101";
const NEW_PIN = "790102";

test.afterAll(async () => {
  await queryDb("DELETE FROM service_pincodes WHERE pincode IN (?, ?)", [SERVED_PIN, NEW_PIN]);
  await queryDb("DELETE FROM leads WHERE message IN (?, ?)", [`PIN ${NEW_PIN}`, `PIN ${SERVED_PIN}`]);
});

test("step 2: an address outside our areas can't go on; Notify me stores one lead", async ({ page }) => {
  test.setTimeout(120_000);
  const phone = await customerWithAddress(page);
  await queryDb("UPDATE addresses SET lat = ?, lng = ? WHERE user_id = (SELECT id FROM profiles WHERE phone = ?)", [FAR.lat, FAR.lng, `+91${phone}`]);

  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await expect(page.getByTestId("outside-area").filter({ visible: true })).toHaveText(/We don't serve this location yet/);

  await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/address$/);
  await expect(page.getByRole("alert").filter({ hasText: "We don't serve this area yet" })).toBeVisible();

  await page.getByTestId("notify-area").filter({ visible: true }).click();
  await expect(page.getByTestId("area-notified").filter({ visible: true })).toBeVisible();
  const leads = await queryDb<{ type: string; source: string; message: string; city: string }>("SELECT type, source, message, city FROM leads WHERE phone = ?", [`+91${phone}`]);
  expect(leads).toEqual([{ type: "area_interest", source: "area_check", message: "PIN 851101 · near 25.20, 86.25", city: "Begusarai" }]);
});

test("staff add an area and import PINs; the website's PIN check follows", async ({ page, browser }) => {
  test.setTimeout(150_000);
  let areaId: string | undefined;
  try {
    await loginWithTestOtp(page, DEMO_ADMIN);
    await expect(page).toHaveURL(/\/en\/admin$/);
    await page.goto("/en/admin/areas");
    await expect(page.getByRole("heading", { name: "Service areas", level: 1 })).toBeVisible();
    await expect(page.getByTestId("admin-areas")).toContainText("Begusarai");

    // A new (switched off) area: the city puts its centre in; the radius is typed.
    await page.getByRole("link", { name: "Add area" }).click();
    await expect(page).toHaveURL(/\/en\/admin\/areas\/new$/);
    const form = page.getByRole("form", { name: "Add area" });
    await form.getByRole("combobox", { name: "City" }).selectOption("Khagaria");
    await expect(form.getByLabel("Latitude")).toHaveValue("25.5022");
    await form.getByLabel("Radius (km)").fill("70");
    await form.getByRole("button", { name: "Add area" }).click();
    await expect(form.getByRole("alert").filter({ hasText: "Radius must be between 0.5 and 50 km." })).toBeVisible();
    await form.getByLabel("Radius (km)").fill("8");
    await form.getByRole("button", { name: "Add area" }).click();
    await expect(page).toHaveURL(/\/en\/admin\/areas\/[0-9a-f-]{36}\?saved=1$/);
    areaId = page.url().match(/areas\/([0-9a-f-]{36})/)![1];
    await expect(page.getByRole("status").filter({ hasText: "Area saved." })).toBeVisible();
    const [area] = await queryDb<{ city: string; radius_km: string; is_active: number }>("SELECT city, radius_km, is_active FROM service_areas WHERE id = ?", [areaId]);
    expect(area).toEqual({ city: "Khagaria", radius_km: "8.00", is_active: 0 });

    // PIN import, then a switch.
    await page.goto("/en/admin/areas");
    const importer = page.getByTestId("pincode-import");
    await importer.getByLabel("Import PIN codes").fill(`pincode,city\n${SERVED_PIN},Begusarai\n${NEW_PIN},Begusarai,0\n12345,Patna`);
    await importer.getByRole("button", { name: "Import" }).click();
    await expect(page.getByTestId("pincode-import-result")).toContainText("2 added, 0 updated, 1 skipped.");
    await expect(page.getByTestId("pincode-import-result")).toContainText("Line 4: not a valid PIN code");
    await page.getByLabel("Find PIN or city").fill("7901");
    await page.getByRole("search").getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/q=7901/);
    const rows = page.getByTestId("admin-pincodes");
    await expect(rows.locator(`[data-pincode="${SERVED_PIN}"]`)).toContainText("Active");
    await rows.getByRole("button", { name: `Switch on PIN ${NEW_PIN}` }).click();
    await expect(rows.locator(`[data-pincode="${NEW_PIN}"]`)).toContainText("Active");
    await rows.getByRole("button", { name: `Switch off PIN ${NEW_PIN}` }).click();
    await expect(rows.locator(`[data-pincode="${NEW_PIN}"]`)).toContainText("Off");

    // The website, signed out: a served PIN links to booking; another offers Notify me.
    const visitor = await browser.newContext();
    try {
      const home = await visitor.newPage();
      await home.goto("/en");
      const check = home.getByTestId("pincode-check").filter({ visible: true });
      await check.getByLabel("Your PIN code").fill(SERVED_PIN);
      await check.getByRole("button", { name: "Check" }).click();
      await expect(check.getByTestId("pincode-served")).toContainText(`Yes! We serve Begusarai (${SERVED_PIN}).`);

      await check.getByLabel("Your PIN code").fill(NEW_PIN);
      await check.getByRole("button", { name: "Check" }).click();
      await expect(check.getByTestId("pincode-not-served")).toContainText(`Not in ${NEW_PIN} yet.`);
      await check.getByRole("button", { name: "Notify me" }).click();
      const lead = check.getByTestId("lead-form-area");
      await lead.getByLabel("Your name").fill("Asha Devi");
      const phone = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
      await lead.getByLabel("Mobile number").fill(phone);
      await lead.getByRole("button", { name: "Notify me" }).click();
      await expect(check.getByTestId("lead-sent")).toContainText("as soon as we start serving your area");
      const stored = await queryDb<{ type: string; source: string; message: string }>("SELECT type, source, message FROM leads WHERE phone = ?", [`+91${phone}`]);
      expect(stored).toEqual([{ type: "area_interest", source: "area_check", message: `PIN ${NEW_PIN}` }]);
    } finally {
      await visitor.close();
    }
  } finally {
    if (areaId) await queryDb("DELETE FROM service_areas WHERE id = ?", [areaId]);
  }
});
