import { expect, test, type Browser, type Page } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P3-T11 (FR-C-12/13): on the booking detail the customer sees the technician card — name, rating,
 * jobs done, skills and Call (only inside the NFR-S-05 window) — and the start code from `assigned`
 * until the job starts. The code is also kept on the phone for the offline page (06 §9). Job states
 * are set in MySQL; the partner's steps have their own specs, and "the mechanic can never read the
 * code" is covered in tests/db/210.
 */

async function customerOn(browser: Browser, phone: string, id: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, phone, `/en/app/bookings/${id}`);
  await expect(page).toHaveURL(new RegExp(`/en/app/bookings/${id}$`));
  return { context, page };
}

/** What the booking detail kept on the phone (written after hydration, so poll for it). */
const savedCodes = (page: Page) => page.evaluate(() => localStorage.getItem("gc-start-codes"));

test("technician card with Call and the start code; the code goes once the job starts, the number a day after completion", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page, "Raju Sharma");
  const [ac] = await queryDb<{ id: string }>("SELECT id FROM service_categories WHERE slug = 'ac-repair'");
  await queryDb("INSERT IGNORE INTO mechanic_skills (mechanic_id, category_id) VALUES (?, ?)", [mechanicId, ac!.id]);
  const [mechanic] = await queryDb<{ phone: string }>("SELECT phone FROM profiles WHERE id = ?", [mechanicId]);
  const { id, phone } = await seedBooking(browser);
  const [code] = await queryDb<{ otp: string }>("SELECT otp FROM booking_otps WHERE booking_id = ?", [id]);
  const [booking] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  const set = (sql: string) => queryDb(`UPDATE bookings SET ${sql}, updated_at = UTC_TIMESTAMP(3) WHERE id = ?`, [id]);

  const customer = await customerOn(browser, phone, id);
  const c = customer.page;
  try {
    // Pending: no technician yet, no code.
    await expect(c.getByTestId("mechanic-finding")).toBeVisible();
    await expect(c.getByTestId("start-otp")).toHaveCount(0);

    await queryDb(
      "UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [mechanicId, id],
    );
    await c.reload();
    const card = c.getByTestId("mechanic-card");
    await expect(card.getByTestId("mechanic-name")).toHaveText("Raju Sharma");
    await expect(card).toContainText("New");
    await expect(card).toContainText("0 jobs done");
    await expect(card).toContainText("AC Repair");
    const call = card.getByRole("link", { name: "Call Raju Sharma" });
    await expect(call).toHaveAttribute("href", `tel:${mechanic!.phone}`);
    await expect(c.getByTestId("start-otp")).toHaveText(code!.otp);
    await expect(c.getByText("Share this code with the technician when they arrive.")).toBeVisible();

    // Kept on the phone: the offline page shows it on the booking's card (P6-T08).
    await expect.poll(() => savedCodes(c)).toContain(code!.otp);
    await c.goto("/en/offline");
    const offline = c.getByTestId("offline-booking");
    await expect(offline).toContainText(`Booking ID: ${booking!.code}`);
    await expect(offline.getByTestId("start-otp")).toHaveText(code!.otp);

    // The job has started (the partner entered the code): the code is gone, here and offline; Call stays.
    await set("status = 'inspecting', arrived_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3)");
    await queryDb("UPDATE booking_otps SET verified_at = UTC_TIMESTAMP(3) WHERE booking_id = ?", [id]);
    await c.goto(`/en/app/bookings/${id}`);
    await expect(c.getByTestId("booking-status")).toHaveText("Inspecting");
    await expect(c.getByTestId("start-otp")).toHaveCount(0);
    await expect(c.getByTestId("call-mechanic")).toBeVisible();
    await expect.poll(() => savedCodes(c)).toBeNull();
    await c.goto("/en/offline");
    await expect(c.getByRole("heading", { name: "You are offline" })).toBeVisible();
    await expect(c.getByTestId("offline-booking")).toContainText("Inspecting");
    await expect(c.getByTestId("start-otp")).toHaveCount(0);

    // Completed more than 24 h ago: the card stays, the number doesn't.
    await set("status = 'completed', completed_at = UTC_TIMESTAMP(3) - INTERVAL 25 HOUR, payment_status = 'paid'");
    await c.goto(`/en/app/bookings/${id}`);
    await expect(card.getByTestId("mechanic-name")).toHaveText("Raju Sharma");
    await expect(c.getByTestId("call-mechanic")).toHaveCount(0);
    await expect(card).toContainText("The technician's number is hidden once the booking is over.");
  } finally {
    await customer.context.close();
  }
});

test("Hindi: Call and the start code while the technician is on the way; signing out clears the saved code", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page, "Mohan Kumar");
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, status = 'on_the_way', assigned_at = UTC_TIMESTAMP(3), journey_started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [mechanicId, id],
  );

  const customer = await customerOn(browser, phone, id);
  try {
    const c = customer.page;
    await c.goto(`/hi/app/bookings/${id}`);
    await expect(c.getByTestId("mechanic-card").getByRole("link", { name: "Mohan Kumar को कॉल करें" })).toHaveText("कॉल करें");
    await expect(c.getByTestId("start-otp")).toHaveText(/^\d{4}$/);
    await expect(c.getByText("टेक्नीशियन के पहुँचने पर यह कोड बताएँ।", { exact: false })).toBeVisible();
    await expect.poll(() => savedCodes(c)).not.toBeNull();

    await c.goto("/en/app/profile");
    await c.getByRole("button", { name: "Sign out" }).click();
    await expect(c).toHaveURL(/\/en$/);
    expect(await savedCodes(c)).toBeNull();
  } finally {
    await customer.context.close();
  }
});
