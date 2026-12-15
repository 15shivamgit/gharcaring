import { expect, test } from "@playwright/test";
import { PRIVACY_CONSENT, bookingsOf, loginWithTestOtp, queryDb, randomTestNumber } from "./helpers";

/*
 * P2-T14: a customer calls / WhatsApps; staff book for them from /admin/bookings/new in under
 * two minutes. The number had no account: one is made (verbal consent recorded). The customer
 * later logs in with their own OTP, accepts the privacy notice, and sees the booking.
 */

const DEMO_ADMIN = "9999900001";

test("admin books for a new WhatsApp caller; the customer logs in later and sees it", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "staff console flow: run once");
  test.slow();

  const phone = randomTestNumber();
  const [ac] = await queryDb<{ id: string }>("SELECT id FROM service_categories WHERE slug = 'ac-repair'");

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await loginWithTestOtp(admin, DEMO_ADMIN);
  await expect(admin).toHaveURL(/\/en\/admin$/);
  await admin.goto("/en/admin/bookings");
  await admin.getByRole("link", { name: "New booking" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/bookings\/new$/);
  const started = Date.now();

  // 1. Caller: unknown number → new customer, name + verbal consent.
  await admin.getByLabel("Customer's mobile number").fill(`${phone.slice(0, 5)} ${phone.slice(5)}`);
  await admin.getByRole("button", { name: "Find" }).click();
  await expect(admin.getByTestId("caller-card")).toContainText("New customer");

  // Create with nothing filled: the missing steps are flagged, nothing is sent.
  await admin.getByRole("button", { name: "Create booking" }).click();
  await expect(admin.getByText("Fill in the marked steps first.")).toBeVisible();

  await admin.getByLabel("Customer's full name").fill("Kamla Devi");
  await admin.getByLabel("Consent taken verbally").check();

  // 2. New address.
  await admin.getByLabel("House / street").fill("Ward 4, Near Kali Mandir");
  await admin.getByLabel("Landmark (optional)").fill("Opposite the post office");
  await admin.getByLabel("Area / locality").fill("Vishnupur");
  await admin.getByRole("region", { name: "2. Address" }).getByLabel("City").selectOption("Begusarai");
  await admin.getByLabel("PIN code").fill("851101");

  // 3. Service + problem, 4. slot, 5. source.
  await admin.getByRole("region", { name: "3. Service and problem" }).getByLabel("Service").selectOption(ac!.id);
  await admin.getByRole("button", { name: "Not cooling", exact: true }).click();
  await expect(admin.getByRole("button", { name: "Not cooling", exact: true })).toHaveAttribute("aria-pressed", "true");
  await admin.locator('label:has(input[name="nb-slot"]:not([disabled]))').first().click();
  await admin.getByRole("radio", { name: "WhatsApp" }).check();
  await admin.getByRole("button", { name: "Create booking" }).click();

  const done = admin.getByTestId("assisted-done");
  await expect(done).toBeVisible();
  const [booking] = await bookingsOf(phone);
  expect(booking).toBeDefined();
  await expect(done).toContainText(`Booking ${booking!.code} created`);
  await expect(done).toContainText(`A customer account was created for +91${phone}`);
  await expect(admin.getByTestId("sms-status")).toContainText("not sent");
  expect(Date.now() - started).toBeLessThan(120_000);

  const [row] = await queryDb<{ source: string; status: string; created_by: string; customer_id: string }>(
    "SELECT source, status, created_by, customer_id FROM bookings WHERE id = ?",
    [booking!.id],
  );
  const [staff] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${DEMO_ADMIN}`]);
  expect(row).toMatchObject({ source: "whatsapp", status: "pending", created_by: staff!.id });
  const [profile] = await queryDb<{ role: string; full_name: string; consent_at: Date | null; verbal_consent_by: string }>(
    "SELECT role, full_name, consent_at, verbal_consent_by FROM profiles WHERE id = ?",
    [row!.customer_id],
  );
  expect(profile).toMatchObject({ role: "customer", full_name: "Kamla Devi", consent_at: null, verbal_consent_by: staff!.id });

  // The staff list filtered by source shows it.
  await admin.goto("/en/admin/bookings");
  await admin.locator('select[name="source"]').filter({ visible: true }).selectOption("whatsapp");
  await admin.getByRole("searchbox", { name: "Search" }).fill(booking!.code);
  await admin.getByRole("button", { name: "Apply" }).click();
  await expect(admin).toHaveURL(/source=whatsapp/);
  const rows = admin.getByTestId("admin-bookings").locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("WhatsApp");
  await expect(rows.first()).toContainText("Kamla Devi");

  // The same number again: now an existing customer with that address and booking.
  await admin.goto("/en/admin/bookings/new");
  await admin.getByLabel("Customer's mobile number").fill(phone);
  await admin.getByRole("button", { name: "Find" }).click();
  const card = admin.getByTestId("caller-card");
  await expect(card).toContainText("Existing customer: Kamla Devi");
  await expect(card).toContainText(booking!.code);
  await expect(admin.getByLabel("Consent taken verbally")).toHaveCount(0);
  await expect(admin.getByRole("radio", { name: /Ward 4, Near Kali Mandir/ })).toBeChecked();
  await adminContext.close();

  // Later the customer logs in with their own number: privacy notice once, then the booking is there.
  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  await loginWithTestOtp(customer, phone);
  await expect(customer).toHaveURL(/\/en\/login\/profile/);
  await expect(customer.getByLabel("Full name")).toHaveValue("Kamla Devi");
  await customer.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
  await customer.getByRole("button", { name: "Continue" }).click();
  await expect(customer).toHaveURL(/\/en\/app$/);
  await customer.goto("/en/app/bookings");
  await expect(customer.getByTestId("booking-list")).toContainText(booking!.code);
  await customerContext.close();
});
