import { expect, test } from "@playwright/test";
import { bookingsOf, loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T23 (09 §6.7b) "done when": a call-back request appears in Leads within seconds, can be
 * assigned, followed up and converted to a booking with prefilled data. Also the contact form's
 * marketing opt-in on the Subscribers screen, and the partner enquiry form on a phone.
 */

const DEMO_ADMIN = "9999900001";

/** Each visitor gets its own IP (the forms allow 5 per hour per IP). */
const visitorIp = () => `e2e-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

/** "YYYY-MM-DDT11:00" for tomorrow in India time. */
function tomorrowIst(): string {
  const ist = new Date(Date.now() + 330 * 60_000 + 86_400_000);
  return `${ist.toISOString().slice(0, 10)}T11:00`;
}

test("call back → Leads: assign, contacted, follow-up, note, convert to a prefilled phone booking", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "the desktop admin console; run once");
  test.slow();
  const phone = await unusedTestNumber();
  const name = `Kamla L${Date.now() % 1_000_000}`;

  // A visitor asks for a call back from the AC repair page.
  const visitorContext = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": visitorIp() } });
  try {
    const visitor = await visitorContext.newPage();
    await visitor.goto("/en/services/ac-repair?utm_source=e2e");
    await visitor.getByText("Prefer to talk? Request a call back").click();
    const form = visitor.getByTestId("lead-form-callback");
    await form.getByLabel("Your name").fill(name);
    await form.getByLabel("Mobile number").fill(phone);
    await form.getByLabel("City").selectOption("begusarai");
    await form.getByLabel("What is the problem? (optional)").fill("Not cooling since morning");
    await form.getByRole("button", { name: "Request a call back" }).click();
    await expect(visitor.getByTestId("lead-sent")).toContainText(`Our team will call you on ${phone}`);
  } finally {
    await visitorContext.close();
  }
  const [lead] = await queryDb<{ id: string; utm: unknown }>("SELECT id, utm FROM leads WHERE phone = ? ORDER BY id DESC LIMIT 1", [`+91${phone}`]);
  expect(lead).toBeDefined();
  const [ac] = await queryDb<{ id: string }>("SELECT id FROM service_categories WHERE slug = 'ac-repair'");

  // Staff: the sidebar badge, then the lead in the list.
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(page.getByRole("complementary").getByTestId("leads-badge")).toBeVisible();
  await expect(page.getByTestId("attention-leads")).toBeVisible();
  await page.goto(`/en/admin/leads?q=${phone.slice(-4)}`);
  const row = page.getByTestId("admin-leads").locator("tbody tr").filter({ hasText: name });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Call back");
  await expect(row).toContainText("New");
  await row.getByRole("link", { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/leads/${lead!.id}$`));
  const details = page.getByTestId("lead-details");
  await expect(details).toContainText("Not cooling since morning");
  await expect(details).toContainText("Service page");
  await expect(details).toContainText("source: e2e");

  // Assign to me, mark contacted, a follow-up tomorrow, a note.
  await page.getByRole("button", { name: "Assign to me" }).click();
  await expect(page.getByTestId("lead-assign").getByRole("status")).toHaveText("Assignment saved.");
  await page.getByRole("button", { name: "Mark contacted" }).click();
  await expect(page.getByTestId("lead-status")).toHaveText("Contacted");
  await page.getByLabel("Follow up on (India time)").fill(tomorrowIst());
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByTestId("lead-status")).toHaveText("Follow-up");
  await page.getByLabel("Add a note").fill("Wants a visit tomorrow evening");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByTestId("lead-notes").getByRole("listitem").first()).toContainText("Wants a visit tomorrow evening");

  // Convert: the phone booking form opens with the lead's number, name, service and message.
  await page.getByRole("link", { name: "Create phone booking" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/bookings/new\\?lead=${lead!.id}$`));
  await expect(page.getByTestId("from-lead").filter({ visible: true })).toBeVisible();
  const phoneBox = page.getByLabel("Customer's mobile number").filter({ visible: true });
  await expect(phoneBox).toHaveValue(phone);
  await page.getByRole("button", { name: "Find" }).filter({ visible: true }).click();
  await expect(page.getByTestId("caller-card")).toContainText("New customer");
  await expect(page.getByLabel("Customer's full name")).toHaveValue(name);
  await page.getByLabel("Consent taken verbally").check();
  await page.getByLabel("House / street").fill("Ward 4, Near Kali Mandir");
  await page.getByLabel("Area / locality").fill("Vishnupur");
  await page.getByLabel("PIN code").fill("851101");
  await expect(page.getByRole("region", { name: "2. Address" }).getByLabel("City")).toHaveValue("Begusarai");
  await expect(page.getByRole("region", { name: "3. Service and problem" }).getByLabel("Service")).toHaveValue(ac!.id);
  await page.locator('label:has(input[name="nb-slot"]:not([disabled]))').first().click();
  await page.getByRole("button", { name: "Create booking" }).click();
  await expect(page.getByTestId("assisted-done")).toBeVisible();

  const [booking] = await bookingsOf(phone);
  expect(booking).toBeDefined();
  const [saved] = await queryDb<{ status: string; converted_booking_id: string; issue_note: string }>(
    "SELECT l.status, l.converted_booking_id, b.issue_note FROM leads l JOIN bookings b ON b.id = l.converted_booking_id WHERE l.id = ?",
    [lead!.id],
  );
  expect(saved).toMatchObject({ status: "converted", issue_note: "Not cooling since morning" });

  // The lead now links to the booking.
  await page.goto(`/en/admin/leads/${lead!.id}`);
  await expect(page.getByTestId("lead-status")).toHaveText("Converted");
  await expect(page.getByTestId("lead-converted")).toContainText(`Converted to booking ${booking!.code}`);
  await expect(page.getByRole("link", { name: "Create phone booking" })).toHaveCount(0);
});

test("contact form: bulk / AMC with the marketing opt-in → Subscribers; unsubscribe", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "the desktop admin console; run once");
  const phone = await unusedTestNumber();

  const visitorContext = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": visitorIp() } });
  try {
    const visitor = await visitorContext.newPage();
    await visitor.goto("/en/contact");
    const form = visitor.getByTestId("lead-form-contact");
    await form.getByLabel("What is this about?").selectOption("bulk");
    await form.getByLabel("Your name").fill("Office Manager");
    await form.getByLabel("Mobile number").fill(phone);
    await form.getByLabel("Email (optional)").fill("office@example.in");
    await form.getByLabel("Your message").fill("We need annual maintenance for 12 ACs");
    await form.getByLabel(/Send me offers and tips/).check();
    await form.getByRole("button", { name: "Send message" }).click();
    await expect(visitor.getByTestId("lead-sent")).toBeVisible();
  } finally {
    await visitorContext.close();
  }
  const [lead] = await queryDb<{ type: string }>("SELECT type FROM leads WHERE phone = ?", [`+91${phone}`]);
  expect(lead?.type).toBe("bulk_amc");

  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.goto(`/en/admin/subscribers?q=${phone.slice(-6)}`);
  const row = page.getByTestId("admin-subscribers").locator("tbody tr").filter({ hasText: `+91${phone}` });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("WhatsApp, SMS");
  await expect(row).toContainText("Contact page");
  await row.getByRole("button", { name: /^Unsubscribe/ }).click();
  await row.getByRole("button", { name: "Yes, unsubscribe" }).click();
  await expect(row).toContainText("Unsubscribed");
});

test("partner enquiry from the Become a partner page, on a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the public form on a phone; the desktop runs cover the rest");
  const phone = await unusedTestNumber();
  await page.setExtraHTTPHeaders({ "x-forwarded-for": visitorIp() });
  await page.goto("/en/become-a-partner");
  await expect(page.getByRole("link", { name: "Register as a partner" })).toHaveAttribute("href", "/en/partner");
  const form = page.getByTestId("lead-form-partner");
  await form.getByLabel("Your name").fill("Raju Mistri");
  await form.getByLabel("Mobile number").fill(phone);
  await form.getByLabel("City").selectOption("other");
  await form.getByLabel("Which appliances do you repair? (optional)").fill("AC, fridge");
  await form.getByRole("button", { name: "Send my details" }).click();
  await expect(page.getByTestId("lead-sent")).toBeVisible();
  const [lead] = await queryDb<{ type: string; city: string | null; source: string }>("SELECT type, city, source FROM leads WHERE phone = ?", [`+91${phone}`]);
  expect(lead).toEqual({ type: "partner_enquiry", city: null, source: "partner_page" });
});
