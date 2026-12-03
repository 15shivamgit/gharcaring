import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, randomTestNumber } from "./helpers";

// Needs MySQL (`pnpm db:up`). P1-T08: address list + form, default, delete; hi/en errors.

async function newCustomer(page: Page) {
  await loginWithTestOtp(page, randomTestNumber());
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, "Ravi Kumar");
  await expect(page).toHaveURL(/\/en\/app$/);
}

const cards = (page: Page) => page.getByTestId("address-card");
/**
 * Visible field by label. Next keeps recently visited pages mounted but hidden (back/forward
 * state), so an earlier address form can still be in the DOM.
 */
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });
const card = (page: Page, label: string) => page.getByRole("article", { name: label, exact: true });

test.describe("addresses (P1-T08)", () => {
  test("empty state → add with validation → second address → default → edit → delete", async ({ page }) => {
    await newCustomer(page);

    // From the profile screen.
    await page.goto("/en/app/profile");
    await page.getByRole("link", { name: "Saved addresses" }).click();
    await expect(page).toHaveURL(/\/en\/app\/addresses$/);
    await expect(page.getByRole("heading", { name: "Add your first address" })).toBeVisible();
    await page.getByRole("link", { name: "Add address" }).click();
    await expect(page).toHaveURL(/\/en\/app\/addresses\/new$/);

    // Nothing filled in: one message per field, nothing saved.
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(page.getByText("Please check the highlighted fields.")).toBeVisible();
    await expect(field(page, "House / flat no., building, street")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Please fill this in.")).toHaveCount(3); // line1, area, pincode

    await field(page, "House / flat no., building, street").fill("House 12, Ward 5");
    await field(page, "Area / locality").fill("Vishnupur");
    await field(page, "PIN code").fill("8511");
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(page.getByText("Enter a valid 6-digit PIN code.")).toBeVisible();
    // Typed values survive the error.
    await expect(field(page, "Area / locality")).toHaveValue("Vishnupur");

    await field(page, "PIN code").fill("851 101");
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(page).toHaveURL(/\/en\/app\/addresses$/);
    await expect(cards(page)).toHaveCount(1);
    await expect(card(page, "Home")).toContainText("Default");
    await expect(card(page, "Home")).toContainText("Begusarai 851101");

    // Second address: custom label + a city outside the list.
    await page.getByRole("link", { name: "Add address" }).click();
    await page.getByText("Other", { exact: true }).click();
    await field(page, "Name for this address").fill("Parents");
    await field(page, "House / flat no., building, street").fill("Near Bazar, Lane 2");
    await field(page, "Area / locality").fill("Bakhri Bazar");
    await field(page, "City").selectOption({ label: "Other city" });
    await field(page, "City / town name").fill("Bakhri");
    await field(page, "PIN code").fill("848201");
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(page).toHaveURL(/\/en\/app\/addresses$/);
    await expect(cards(page)).toHaveCount(2);
    await expect(card(page, "Parents")).not.toContainText("Default");

    // Make it the default: the badge moves and it is listed first.
    await card(page, "Parents").getByRole("button", { name: "Set as default" }).click();
    await expect(card(page, "Parents")).toContainText("Default");
    await expect(card(page, "Home")).not.toContainText("Default");
    await expect(cards(page).first()).toHaveAttribute("aria-label", "Parents");

    // Edit: the form opens with the saved values, including the custom city.
    await card(page, "Parents").getByRole("link", { name: "Edit" }).click();
    await expect(field(page, "Name for this address")).toHaveValue("Parents");
    await expect(field(page, "City / town name")).toHaveValue("Bakhri");
    await field(page, "Landmark (optional)").fill("Near Durga Mandir");
    await page.getByRole("button", { name: "Save address" }).click();
    await expect(card(page, "Parents")).toContainText("Near Durga Mandir");

    // Delete needs a confirmation; cancelling keeps it.
    await card(page, "Home").getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete this address?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(cards(page)).toHaveCount(2);

    await card(page, "Home").getByRole("button", { name: "Delete" }).click();
    await dialog.getByRole("button", { name: "Yes, delete" }).click();
    await expect(cards(page)).toHaveCount(1);
    await expect(card(page, "Parents")).toContainText("Default");
  });

  test("validation messages in Hindi; other users' addresses are not found", async ({ page, browser }) => {
    await newCustomer(page);
    await page.goto("/hi/app/addresses/new");
    await page.getByRole("button", { name: "पता सेव करें" }).click();
    await expect(page.getByText("कृपया लाल रंग वाले खाने जाँचें।")).toBeVisible();
    await expect(page.getByText("कृपया यह भरें।")).toHaveCount(3);

    await field(page, "मकान / फ़्लैट नंबर, बिल्डिंग, गली").fill("मकान 4");
    await field(page, "मोहल्ला / इलाका").fill("लोहियानगर");
    await field(page, "पिन कोड").fill("051101");
    await page.getByRole("button", { name: "पता सेव करें" }).click();
    await expect(page.getByText("सही 6 अंकों का पिन कोड डालें।")).toBeVisible();
    await field(page, "पिन कोड").fill("851101");
    await page.getByRole("button", { name: "पता सेव करें" }).click();
    await expect(page).toHaveURL(/\/hi\/app\/addresses$/);
    await expect(card(page, "घर")).toContainText("बेगूसराय 851101");

    // Someone else opening this address's edit URL gets a 404.
    const editHref = await card(page, "घर").getByRole("link", { name: "बदलें" }).getAttribute("href");
    const other = await browser.newPage();
    await newCustomer(other);
    // (The page streams, so the HTTP status may already be 200; the not-found UI is what counts.)
    await other.goto(editHref!.replace("/hi/", "/en/"));
    await expect(other.getByText("Page not found")).toBeVisible();
    await expect(field(other, "House / flat no., building, street")).toHaveCount(0);
    await other.close();
  });
});
