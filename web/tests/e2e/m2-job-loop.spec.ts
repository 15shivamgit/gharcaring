import { devices, expect, test, type Page } from "@playwright/test";
import { approvedPartner, bookAc, bookingsOf, customerWithAddress, loginWithTestOtp, queryDb, randomTestNumber } from "./helpers";

/*
 * P3-T13 · Milestone M2 (guides/06 §2, flow 4): one booking from start to finish, with the customer,
 * the admin and the technician each in their own browser, all through the real screens:
 * customer books → admin assigns → technician starts the journey → arrives → types the start code
 * the customer reads out → sends an estimate → customer approves → technician completes the job and
 * collects the money → customer, technician and admin all show the job completed.
 *
 * Two things are set in MySQL: the technician's approval with the AC skill (their onboarding and
 * approval have their own specs), and the "clock" — the booked slot is moved to one already open
 * for Start journey (2 h before it starts), instead of waiting for it.
 * The customer's and admin's pages are never reloaded: they follow the job by polling (P2-T08).
 */

const DEMO_ADMIN = "9999900001";
const IST_NOW = "CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')";
/** A date whose 9 AM slot is already open for Start journey (from 7 AM IST), whatever the hour. */
const OPEN_DAY = `DATE(${IST_NOW} - INTERVAL 7 HOUR)`;
/** One poll (~10 s) plus a slow runner. */
const POLLED = { timeout: 25_000 };

test.skip(({ isMobile }) => !isMobile, "customer and technician on phones; run once");

const jobStatus = (page: Page) => page.getByTestId("job-status");
const jobAction = (page: Page) => page.getByTestId("job-action");

test("M2: customer books → admin assigns → technician does the job with the start code and an estimate → completed everywhere", async ({
  page: partner,
  context: partnerContext,
  browser,
}) => {
  test.setTimeout(300_000); // three logins, the booking wizard and several polls

  // The technician: approved, with the AC skill (so the admin needs no override reason).
  const name = `Kishore Yadav ${randomTestNumber().slice(-5)}`; // unique in the assign picker
  const mechanicId = await approvedPartner(partner, name);
  await queryDb("INSERT INTO mechanic_skills (mechanic_id, category_id) SELECT ?, id FROM service_categories WHERE slug = 'ac-repair'", [mechanicId]);
  await partnerContext.grantPermissions(["geolocation"]);
  await partnerContext.setGeolocation({ latitude: 25.4182, longitude: 86.1272 });

  const customerContext = await browser.newContext();
  const adminContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  try {
    // 1. The customer books an AC repair through the wizard.
    const customer = await customerContext.newPage();
    const phone = await customerWithAddress(customer);
    const id = await bookAc(customer);
    const code = (await bookingsOf(phone)).find((b) => b.id === id)!.code;
    await expect(customer.getByTestId("booking-status")).toHaveText("Pending");

    // 2. The admin finds it and assigns the technician.
    const admin = await adminContext.newPage();
    await loginWithTestOtp(admin, DEMO_ADMIN);
    await expect(admin).toHaveURL(/\/en\/admin$/);
    await admin.goto(`/en/admin/bookings?q=${code}`);
    await admin.getByTestId("admin-bookings").getByRole("link", { name: code }).click();
    await expect(admin.getByRole("heading", { level: 1, name: code })).toBeVisible();
    await admin.getByRole("button", { name: "Assign technician" }).click();
    const picker = admin.getByRole("dialog", { name: "Choose a technician" });
    await picker.getByRole("radio", { name: new RegExp(`^${name}`) }).check();
    await expect(picker.getByLabel("Reason to assign anyway")).toHaveCount(0); // skilled and free
    await picker.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(admin.getByTestId("admin-booking-status")).toHaveText("Assigned");

    // The customer's page follows: the technician, their number and the start code.
    await expect(customer.getByTestId("booking-status")).toHaveText("Assigned", POLLED);
    await expect(customer.getByTestId("mechanic-name")).toHaveText(name);
    await expect(customer.getByTestId("call-mechanic")).toBeVisible();
    await expect(customer.getByTestId("start-otp")).toBeVisible();

    // The day of the job comes (see above).
    await queryDb(`UPDATE bookings SET scheduled_date = ${OPEN_DAY}, time_slot = '09_12' WHERE id = ?`, [id]);

    // 3. The technician opens the job from My jobs and starts the journey.
    await partner.goto("/en/partner/jobs");
    await partner.getByTestId("job-card").filter({ visible: true }).click();
    await expect(partner).toHaveURL(new RegExp(`/en/partner/jobs/${id}$`));
    await expect(partner.getByTestId("job-customer")).toHaveText("Ravi Kumar");
    await expect(partner.getByTestId("call-customer")).toHaveAttribute("href", `tel:+91${phone}`);
    await expect(jobAction(partner)).toHaveText("Start journey");
    await jobAction(partner).click();
    await expect(jobStatus(partner)).toHaveText("On the way");
    await expect(customer.getByTestId("booking-status")).toHaveText("On the way", POLLED);

    // 4. Arrives at the address's pin (HOME_PIN, so no location_mismatch). The arrival reading
    // must be ≤ 10 s old; a real phone keeps reporting, the emulated GPS only when it is set.
    await partnerContext.setGeolocation({ latitude: 25.4182, longitude: 86.1272 });
    await jobAction(partner).click();
    await expect(jobStatus(partner)).toHaveText("Arrived");
    await expect(customer.getByTestId("booking-status")).toHaveText("Arrived", POLLED);

    // 5. The customer reads out the start code on their screen; the technician types it.
    const startCode = (await customer.getByTestId("start-otp").textContent())!.replace(/\D/g, "");
    expect(startCode).toMatch(/^\d{4}$/);
    await expect(jobAction(partner)).toHaveText("Enter start code");
    await jobAction(partner).click();
    await expect(partner.getByTestId("start-code-digit").first()).toBeFocused();
    await partner.keyboard.type(startCode);
    await partner.getByRole("button", { name: "Start job" }).click();
    await expect(jobStatus(partner)).toHaveText("Inspecting");
    await expect(customer.getByTestId("booking-status")).toHaveText("Inspecting", POLLED);
    await expect(customer.getByTestId("start-otp")).toHaveCount(0); // used up

    // 6. The technician sends an estimate: a rate-card item within its usual range.
    await jobAction(partner).click();
    await expect(partner).toHaveURL(new RegExp(`/en/partner/jobs/${id}/estimate$`));
    await partner.getByTestId("quick-pick").filter({ hasText: "Gas refill (full)" }).click();
    await expect(partner.getByTestId("estimate-price").first()).toBeFocused();
    await partner.keyboard.type("2500");
    await expect(partner.getByTestId("builder-with-fee")).toHaveText("₹2,699");
    await partner.getByRole("button", { name: "Send to customer" }).click();
    await expect(partner).toHaveURL(new RegExp(`/en/partner/jobs/${id}$`));
    await expect(jobStatus(partner)).toHaveText("Estimate sent");

    // 7. The customer sees it and approves.
    await expect(customer.getByTestId("booking-status")).toHaveText("Estimate sent", POLLED);
    const estimate = customer.getByTestId("estimate-card");
    await expect(estimate.getByTestId("estimate-line")).toHaveCount(1);
    await expect(estimate.getByTestId("estimate-line")).toContainText("Gas refill (full)");
    await expect(estimate.getByTestId("estimate-total-to-pay")).toHaveText("₹2,699");
    await customer.getByRole("button", { name: "Approve & start repair" }).click();
    await expect(customer.getByTestId("booking-status")).toHaveText("In repair");

    // 8. The technician's page notices; they finish and collect the money in cash.
    await expect(jobStatus(partner)).toHaveText("In repair", POLLED);
    await expect(jobAction(partner)).toHaveText("Complete job");
    await jobAction(partner).click();
    const sheet = partner.getByRole("dialog");
    await expect(sheet.getByTestId("collect-amount")).toHaveText("₹2,699");
    await sheet.getByRole("radio", { name: /^Cash/ }).check();
    await partner.getByTestId("collect-confirm").click();

    // 9. Completed on all three screens; the customer gets the receipt.
    await expect(jobStatus(partner)).toHaveText("Completed");
    await expect(partner.getByTestId("job-status-line")).toHaveText("Job completed. Collected ₹2,699.");
    await expect(jobAction(partner)).toHaveCount(0);
    await expect(customer.getByTestId("booking-status")).toHaveText("Completed", POLLED);
    await expect(customer.getByTestId("receipt-amount")).toHaveText("₹2,699");
    await expect(customer.getByTestId("receipt-method")).toHaveText("Paid in cash");
    await expect(customer.getByTestId("payment-due")).toHaveCount(0);
    await expect(admin.getByTestId("admin-booking-status")).toHaveText("Completed", POLLED);

    // The record: one booking, one payment, every step in the timeline.
    const [b] = await queryDb<{ status: string; payment_status: string; mechanic_id: string; total_due_paise: number }>(
      "SELECT status, payment_status, mechanic_id, total_due_paise FROM bookings WHERE id = ?",
      [id],
    );
    expect(b).toEqual({ status: "completed", payment_status: "paid", mechanic_id: mechanicId, total_due_paise: 269900 });
    const pays = await queryDb<{ amount_paise: number; method: string; collected_by: string }>(
      "SELECT amount_paise, method, collected_by FROM payments WHERE booking_id = ?",
      [id],
    );
    expect(pays).toEqual([{ amount_paise: 269900, method: "cash", collected_by: mechanicId }]);
    const events = await queryDb<{ event: string }>("SELECT event FROM booking_events WHERE booking_id = ? ORDER BY id", [id]);
    // The pinned booking (P4-T04) was first offered round automatically; nobody was near, so the
    // admin assigned it. When that round logged `dispatch_*` depends on the after-commit timing.
    expect(events.map((e) => e.event).filter((e) => !e.startsWith("dispatch_"))).toEqual([
      "created",
      "assigned",
      "journey_started",
      "arrived",
      "otp_verified",
      "estimate_submitted",
      "estimate_approved",
      "completed", // the payment is recorded with it
    ]);

    // P6-T03: each step wrote its recipients' notifications (06 §13), and the push ran after the
    // response: nobody turned notifications on here, so every try ends `skipped` (still `pending`
    // would mean the after-commit push never ran).
    const notices = async () =>
      (
        await queryDb<{ who: string; type: string; push_status: string; push_attempts: number }>(
          `SELECT IF(n.user_id = b.customer_id, 'customer', IF(n.user_id = b.mechanic_id, 'technician', 'other')) AS who,
                  n.type, n.push_status, n.push_attempts
             FROM notifications n JOIN bookings b ON b.id = n.booking_id WHERE n.booking_id = ?`,
          [id],
        )
      )
        .map((r) => `${r.who}:${r.type}:${r.push_status}:${r.push_attempts}`)
        .sort();
    await expect
      .poll(notices)
      .toEqual(
        [
          "customer:booking_created",
          "customer:booking_assigned",
          "technician:job_assigned",
          "customer:journey_started",
          "customer:technician_arrived",
          "customer:estimate_ready",
          "technician:estimate_approved",
          "customer:job_completed",
        ]
          .map((s) => `${s}:skipped:1`)
          .sort(),
      );
  } finally {
    await customerContext.close();
    await adminContext.close();
  }
});
