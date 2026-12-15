import { devices, expect, test } from "@playwright/test";
import { PRIVACY_CONSENT, bookAc, bookingsOf, customerWithAddress, loginWithTestOtp, queryDb, randomTestNumber } from "./helpers";

/*
 * P3-T15 (ADR-028): the admin adds a store and an in-house technician at it; the technician logs
 * in with their own OTP, goes online and completes a job — in the partner app without Earnings and
 * without "UPI to you". The admin assigns the job from the picker, where they show as In-house.
 * The job's middle steps (journey, start code, estimate) have their own specs (M2): here the
 * booking is moved to "In repair" in MySQL after it is assigned.
 */

const DEMO_ADMIN = "9999900001";

test.skip(({ isMobile }) => !isMobile, "the technician on a phone; run once");

test("admin adds a store and an in-house technician, who logs in with OTP, goes online and completes a job", async ({ page: tech, browser }) => {
  test.setTimeout(240_000);
  const suffix = randomTestNumber().slice(-5);
  const storeName = `GharCare Store ${suffix}`;
  const name = `Ramvilas Paswan ${suffix}`; // unique in the assign picker
  const phone = randomTestNumber();

  const adminContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  const customerContext = await browser.newContext();
  try {
    // 1. The store.
    const admin = await adminContext.newPage();
    await loginWithTestOtp(admin, DEMO_ADMIN);
    await expect(admin).toHaveURL(/\/en\/admin$/);
    await admin.getByRole("link", { name: "Stores", exact: true }).filter({ visible: true }).first().click();
    await expect(admin.getByRole("heading", { level: 1, name: "Stores" })).toBeVisible();
    await admin.getByRole("link", { name: "Add store" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: "Add store" })).toBeVisible();
    const save = admin.getByRole("button", { name: "Add store" });
    await expect(save).toBeEnabled(); // hydrated
    await admin.getByLabel("Store name").fill(storeName);
    await admin.getByLabel("City").selectOption("Begusarai");
    await admin.getByLabel("Address").fill("Main Road, near Kali Asthan");
    await admin.getByLabel("Phone (optional)").fill("98765 43210");
    await admin.getByRole("button", { name: "Sun", exact: true }).click();
    await admin.getByLabel("Latitude").fill("25.4182");
    await admin.getByLabel("Longitude").fill("86.1272");
    await save.click();
    await expect(admin).toHaveURL(/\/en\/admin\/stores\/[0-9a-f-]{36}\?saved=1$/);
    const storeId = admin.url().match(/stores\/([0-9a-f-]{36})/)![1]!;
    await expect(admin.getByRole("status")).toContainText("Saved.");
    await expect(admin.getByText("No in-house technicians at this store yet.")).toBeVisible();

    // The Contact page lists it (prerendered: it may serve the old copy once while it rebuilds).
    const visitor = await customerContext.newPage();
    const stores = visitor.getByTestId("contact-stores");
    await expect(async () => {
      await visitor.goto("/en/contact");
      await expect(stores).toContainText(storeName, { timeout: 1_000 });
    }).toPass({ timeout: 20_000, intervals: [1_000] });
    const listed = stores.getByRole("listitem").filter({ hasText: storeName });
    await expect(listed).toContainText("Closed on Sun");
    await expect(listed.getByRole("link", { name: "Directions" })).toHaveAttribute("href", /destination=25\.4182,86\.1272$/);
    await expect(listed.getByRole("link", { name: /^Call/ })).toHaveAttribute("href", "tel:+919876543210");

    // 2. The in-house technician, from the store page: the store is already chosen.
    await admin.getByRole("link", { name: "Add in-house technician" }).click();
    await expect(admin).toHaveURL(new RegExp(`/en/admin/partners/in-house/new\\?store=${storeId}$`));
    const add = admin.getByRole("button", { name: "Add technician" });
    await expect(add).toBeEnabled(); // hydrated
    await expect(admin.getByRole("combobox", { name: /^Store/ })).toHaveValue(storeId);
    await admin.getByLabel("Technician's mobile number").fill(phone);
    await admin.getByLabel("Full name").fill(name);
    await admin.getByRole("button", { name: /AC Repair/ }).click();
    await admin.getByLabel("The technician agreed").check();
    await add.click();
    await expect(admin).toHaveURL(/\/en\/admin\/partners\/[0-9a-f-]{36}\?added=1$/);
    const mechanicId = admin.url().match(/partners\/([0-9a-f-]{36})/)![1]!;
    await expect(admin.getByTestId("added-notice")).toContainText(`${name} is approved and works from ${storeName}.`);
    await expect(admin.getByTestId("added-notice")).toContainText(`log in with +91${phone}`);
    await expect(admin.getByTestId("partner-status")).toHaveText("Approved");
    await expect(admin.getByTestId("partner-in-house")).toHaveText(`In-house · ${storeName}`);
    await expect(admin.getByRole("heading", { name: "Documents" })).toHaveCount(0);

    // The partners list: the In-house filter finds them.
    await admin.goto(`/en/admin/partners?tab=approved&type=in_house&q=${phone}`);
    const row = admin.getByTestId("admin-partners").getByRole("row").filter({ hasText: name });
    await expect(row.getByTestId("in-house-chip")).toHaveText("In-house");
    await admin.getByRole("navigation", { name: "Type" }).getByRole("link", { name: "Partners", exact: true }).click();
    await expect(admin.getByTestId("partners-empty")).toBeVisible();

    // 3. A customer books; the admin assigns the in-house technician from the picker.
    const customer = await customerContext.newPage();
    const customerPhone = await customerWithAddress(customer);
    const id = await bookAc(customer);
    const code = (await bookingsOf(customerPhone)).find((b) => b.id === id)!.code;
    await admin.goto(`/en/admin/bookings/${id}`);
    await expect(admin.getByRole("heading", { level: 1, name: code })).toBeVisible();
    await admin.getByRole("button", { name: "Assign technician" }).click();
    const picker = admin.getByRole("dialog", { name: "Choose a technician" });
    const option = picker.locator("label").filter({ hasText: name });
    await expect(option).toContainText("In-house");
    await picker.getByRole("radio", { name: new RegExp(`^${name}`) }).check();
    await expect(picker.getByLabel("Reason to assign anyway")).toHaveCount(0); // skilled and free
    await picker.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(admin.getByTestId("admin-booking-status")).toHaveText("Assigned");

    // 4. The technician logs in with their own number: privacy notice, language, and online.
    await loginWithTestOtp(tech, phone);
    await expect(tech).toHaveURL(/\/en\/login\/profile/);
    await expect(tech.getByLabel("Full name")).toHaveValue(name);
    await tech.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
    await tech.getByRole("button", { name: "Continue" }).click();
    await expect(tech).toHaveURL(/\/en\/partner\/language$/);
    await tech.getByTestId("language-en").click();
    await expect(tech).toHaveURL(/\/en\/partner$/);
    const online = tech.getByRole("switch", { name: "Online" });
    await online.click(); // waits until hydrated
    await expect(online).toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => (await queryDb<{ is_online: number }>("SELECT is_online FROM mechanics WHERE id = ?", [mechanicId]))[0]!.is_online).toBe(1);

    // No Earnings for a salaried technician: not in the nav, and the page sends them home.
    const nav = tech.getByRole("navigation", { name: "App navigation" });
    await expect(nav.getByRole("link", { name: "Jobs" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Profile" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Earnings" })).toHaveCount(0);
    await tech.goto("/en/partner/earnings");
    await expect(tech).toHaveURL(/\/en\/partner$/);

    // 5. The repair is done (see above); they complete the job and collect cash — no "UPI to you".
    await queryDb(
      "UPDATE bookings SET status = 'in_repair', journey_started_at = UTC_TIMESTAMP(3), arrived_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [id],
    );
    await tech.goto(`/en/partner/jobs/${id}`);
    await expect(tech.getByTestId("job-status")).toHaveText("In repair");
    await tech.getByTestId("job-action").click();
    const sheet = tech.getByRole("dialog");
    await expect(sheet.getByRole("radio", { name: /^Cash/ })).toBeVisible();
    await expect(sheet.getByRole("radio", { name: /^UPI to you/ })).toHaveCount(0);
    await sheet.getByRole("radio", { name: /^Cash/ }).check();
    await tech.getByTestId("collect-confirm").click();
    await expect(tech.getByTestId("job-status")).toHaveText("Completed");

    // The record: completed and paid in cash, collected by the in-house technician.
    const [b] = await queryDb<{ status: string; payment_status: string; mechanic_id: string }>("SELECT status, payment_status, mechanic_id FROM bookings WHERE id = ?", [id]);
    expect(b).toEqual({ status: "completed", payment_status: "paid", mechanic_id: mechanicId });
    const pays = await queryDb<{ method: string; paid_to: string; collected_by: string }>("SELECT method, paid_to, collected_by FROM payments WHERE booking_id = ?", [id]);
    expect(pays).toEqual([{ method: "cash", paid_to: "mechanic", collected_by: mechanicId }]);
    const [m] = await queryDb<{ employment_type: string; store_id: string; jobs_completed: number }>(
      "SELECT employment_type, store_id, jobs_completed FROM mechanics WHERE id = ?",
      [mechanicId],
    );
    expect(m).toEqual({ employment_type: "in_house", store_id: storeId, jobs_completed: 1 });
  } finally {
    await adminContext.close();
    await customerContext.close();
  }
});
