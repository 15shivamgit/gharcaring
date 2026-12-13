import { expect, test, type Page } from "@playwright/test";
import { bookAc, bookingsOf, customerWithAddress, loginWithTestOtp, queryDb } from "./helpers";

/*
 * P2-T13 · Milestone M1 (guides/06 §2, flows 2, 3 and 8):
 *  1. a customer books through the wizard → the booking shows in My bookings and in the admin list
 *     → the admin assigns a seeded technician → the customer's booking shows `assigned` with the
 *     technician and the same start code as the database; cancelling then is still free;
 *  2. the cancellation rules after the technician sets off: customer fee at `arrived`, no customer
 *     cancel once the job has started, and staff cancels are always free.
 * The technician app arrives in Phase 3, so its status steps are set directly in MySQL here.
 */

const DEMO_ADMIN = "9999900001";
const MOHAN = "Mohan Mistri"; // db/seed/demo.ts: approved, AC + fridge skills

async function openInAdmin(admin: Page, code: string) {
  await admin.goto(`/en/admin/bookings?q=${code}`);
  const rows = admin.getByTestId("admin-bookings").locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await rows.getByRole("link", { name: code }).click();
  await expect(admin.getByRole("heading", { level: 1, name: code })).toBeVisible();
}

async function mohanId(): Promise<string> {
  const [row] = await queryDb<{ id: string }>(
    "SELECT m.id FROM mechanics m JOIN profiles p ON p.id = m.id WHERE p.full_name = ? AND m.status = 'approved' LIMIT 1",
    [MOHAN],
  );
  return row!.id;
}

/** Stands in for the technician app (Phase 3): moves the booking along with Mohan on it. */
async function moveTo(id: string, status: "on_the_way" | "arrived" | "inspecting") {
  await queryDb(
    "UPDATE bookings SET status = ?, mechanic_id = ?, assigned_at = COALESCE(assigned_at, UTC_TIMESTAMP(3)), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [status, await mohanId(), id],
  );
}

test("M1: customer books → admin assigns → customer sees it assigned; cancelling then is free", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "two browsers; run once");
  test.setTimeout(180_000); // whole wizard + two logins; ~60 s alone, slower beside other workers

  // Customer books through the whole wizard.
  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  const phone = await customerWithAddress(customer);
  const id = await bookAc(customer);
  const code = (await bookingsOf(phone))[0]!.code;
  await expect(customer.getByTestId("booking-status")).toHaveText("Pending");
  await expect(customer.getByTestId("mechanic-finding")).toBeVisible();

  // It is in My bookings…
  await customer.goto("/en/app/bookings");
  const card = customer.getByTestId("booking-card").filter({ hasText: "AC Repair" });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Pending");

  // …and in the admin list, unassigned.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await loginWithTestOtp(admin, DEMO_ADMIN);
  await expect(admin).toHaveURL(/\/en\/admin$/);
  await admin.goto(`/en/admin/bookings?q=${code}`);
  const row = admin.getByTestId("admin-bookings").locator("tbody tr");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Pending");
  await expect(row).toContainText("Unassigned");

  // Admin assigns Mohan.
  await openInAdmin(admin, code);
  await admin.getByRole("button", { name: "Assign technician" }).click();
  const picker = admin.getByRole("dialog", { name: "Choose a technician" });
  await picker.getByRole("radio", { name: new RegExp(MOHAN) }).check();
  const override = picker.getByLabel("Reason to assign anyway");
  if (await override.isVisible()) await override.fill("e2e: Mohan already has a test job in this slot");
  await picker.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(admin.getByTestId("admin-booking-status")).toHaveText("Assigned");

  // Customer's booking: assigned, the technician, and the start code from booking_otps.
  await card.click();
  await expect(customer).toHaveURL(new RegExp(`/en/app/bookings/${id}$`));
  await expect(customer.getByTestId("booking-status")).toHaveText("Assigned");
  await expect(customer.getByTestId("mechanic-card")).toContainText(MOHAN);
  const [otp] = await queryDb<{ otp: string }>("SELECT otp FROM booking_otps WHERE booking_id = ?", [id]);
  await expect(customer.getByTestId("start-otp")).toHaveText(otp!.otp);
  await expect(customer.getByRole("button", { name: "Reschedule" })).toBeVisible();

  // Still free to cancel: nobody has set off yet.
  await customer.getByRole("button", { name: "Cancel booking" }).click();
  const confirm = customer.getByRole("dialog", { name: "Cancel this booking?" });
  await expect(confirm).toContainText("Cancelling is free right now.");
  await confirm.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(customer.getByTestId("booking-status")).toHaveText("Cancelled");
  await expect(customer.getByTestId("start-otp")).toHaveCount(0);
  expect((await bookingsOf(phone))[0]).toMatchObject({ status: "cancelled", cancellation_fee_paise: 0 });

  // The admin page follows (P2-T08 polling) and the timeline says who cancelled.
  await expect(admin.getByTestId("admin-booking-status")).toHaveText("Cancelled", { timeout: 15_000 });
  await expect(admin.getByTestId("admin-timeline").locator('li[data-event="cancelled"]')).toContainText("by Ravi Kumar");
  await expect(admin.getByRole("button", { name: "Assign technician" })).toHaveCount(0);

  await customerContext.close();
  await adminContext.close();
});

test("cancellation rules once the technician has set off", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "two browsers; run once");
  test.setTimeout(180_000); // whole wizard + two logins; ~60 s alone, slower beside other workers
  const customerContext = await browser.newContext();
  const customer = await customerContext.newPage();
  const phone = await customerWithAddress(customer);
  const arrivedId = await bookAc(customer);
  const startedId = await bookAc(customer);

  // Arrived at the door: the customer may still cancel, with the late fee.
  await moveTo(arrivedId, "arrived");
  await customer.goto(`/en/app/bookings/${arrivedId}`);
  await expect(customer.getByTestId("booking-status")).toHaveText("Arrived");
  await customer.getByRole("button", { name: "Cancel booking" }).click();
  const confirm = customer.getByRole("dialog", { name: "Cancel this booking?" });
  await expect(confirm).toContainText("a cancellation fee of ₹49 applies");
  await confirm.getByRole("button", { name: "Cancel and pay ₹49" }).click();
  // Online payment is on by default (P7-T08): the fee is paid online on the cancelled booking.
  await expect(customer.getByText("Late-cancel fee: ₹49. You can pay it online here.")).toBeVisible();
  await expect(customer.getByRole("button", { name: "Pay ₹49 online" })).toBeVisible();

  // The job has started (inspecting): no cancel for the customer, and no start code any more.
  await moveTo(startedId, "inspecting");
  await customer.goto(`/en/app/bookings/${startedId}`);
  await expect(customer.getByTestId("booking-status")).toHaveText("Inspecting");
  await expect(customer.getByRole("button", { name: "Cancel booking" })).toHaveCount(0);
  await expect(customer.getByRole("button", { name: "Reschedule" })).toHaveCount(0);
  await expect(customer.getByTestId("start-otp")).toHaveCount(0);

  // Staff can still cancel it (reason required), and staff cancels never charge the customer.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await loginWithTestOtp(admin, DEMO_ADMIN);
  await expect(admin).toHaveURL(/\/en\/admin$/);
  const startedCode = (await bookingsOf(phone)).find((b) => b.id === startedId)!.code;
  await openInAdmin(admin, startedCode);
  await expect(admin.getByRole("button", { name: "Unassign" })).toHaveCount(0); // only while assigned
  await admin.getByRole("button", { name: "Cancel booking" }).click();
  const cancel = admin.getByRole("dialog", { name: "Cancel this booking?" });
  await cancel.getByLabel("Reason (required)").fill("Part not available, customer agreed");
  await cancel.getByRole("button", { name: "Cancel booking" }).click();
  await expect(admin.getByTestId("admin-booking-status")).toHaveText("Cancelled");

  await customer.reload();
  await expect(customer.getByTestId("booking-status")).toHaveText("Cancelled");
  await expect(customer.getByText(/Cancellation fee due|Late-cancel fee/)).toHaveCount(0);

  const rows = await bookingsOf(phone);
  expect(rows.find((b) => b.id === arrivedId)).toMatchObject({ status: "cancelled", cancellation_fee_paise: 4900 });
  expect(rows.find((b) => b.id === startedId)).toMatchObject({
    status: "cancelled",
    cancellation_fee_paise: 0,
    cancel_reason: "Part not available, customer agreed",
  });

  await customerContext.close();
  await adminContext.close();
});
