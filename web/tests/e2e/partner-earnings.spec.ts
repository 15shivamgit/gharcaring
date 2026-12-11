import { expect, test } from "@playwright/test";
import { approvedPartner, queryDb, seedBooking } from "./helpers";

/*
 * P7-T05 (08 §1.4.1): the partner completes a cash job and a UPI-to-them job, then reads
 * Earnings — balance, today's numbers, the job rows, the 7-day bars, a payout and the period tabs —
 * and the numbers match the ledger. The commission percent is read from the ledger's note:
 * admin-settings.spec may change the setting while this runs. (Money GharCare holds is covered by
 * pay-online.spec and the DB tests; "UPI to GharCare" would share partner-payment's UPI setting.)
 */

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

/** Like formatINR: "₹4,099", or "₹819.80" when there are paise. */
const rupees = (paise: number) => {
  const digits = paise % 100 ? 2 : 0;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(paise / 100);
};

test("Earnings: balance, today's numbers and jobs match the ledger; tabs and Hindi work", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page);

  // Empty first: settled, no jobs.
  await page.goto("/en/partner/earnings");
  await expect(page.getByTestId("earnings-balance")).toHaveAttribute("data-state", "settled");
  await expect(page.getByTestId("earnings-jobs-empty")).toHaveText("No paid jobs in this period.");
  await expect(page.getByTestId("earnings-settlements-empty")).toBeVisible();

  // Two jobs in repair (set in MySQL), collected in the app: cash, then UPI to the partner.
  const jobs: string[] = [];
  for (const total of [409900, 59900]) {
    const { id } = await seedBooking(browser);
    await queryDb(
      "UPDATE bookings SET mechanic_id = ?, assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), status = 'in_repair', approved_estimate_paise = ?, total_due_paise = ? WHERE id = ?",
      [mechanicId, total - 19900, total, id],
    );
    jobs.push(id);
  }
  for (const [id, method] of [
    [jobs[0], /^Cash/],
    [jobs[1], /^UPI to you/],
  ] as const) {
    await page.goto(`/en/partner/jobs/${id}`);
    await page.getByTestId("job-action").filter({ visible: true }).click();
    await page.getByRole("dialog").getByRole("radio", { name: method }).check();
    await page.getByTestId("collect-confirm").click();
    await expect(page.getByTestId("job-status").filter({ visible: true })).toHaveText("Completed");
  }

  const ledger = await queryDb<{ entry_type: string; amount_paise: number; note: string | null; booking_id: string }>(
    "SELECT entry_type, amount_paise, note, booking_id FROM mechanic_ledger WHERE mechanic_id = ?",
    [mechanicId],
  );
  const commissionOf = (id: string) => -(ledger.find((r) => r.booking_id === id && r.entry_type === "commission")?.amount_paise ?? 0);
  const balance = ledger.reduce((s, r) => s + r.amount_paise, 0);
  const cashCommission = commissionOf(jobs[0]!);
  const upiCommission = commissionOf(jobs[1]!);
  // The partner kept both: they owe both commissions.
  expect(balance).toBe(-(cashCommission + upiCommission));

  await page.goto("/en/partner/earnings");
  const card = page.getByTestId("earnings-balance");
  await expect(card).toHaveAttribute("data-state", balance > 0 ? "owesYou" : balance < 0 ? "youOwe" : "settled");
  if (balance !== 0) await expect(page.getByTestId("earnings-balance-amount")).toHaveText(rupees(Math.abs(balance)));
  await expect(page.getByTestId("earnings-jobs")).toHaveText("2");
  await expect(page.getByTestId("earnings-amount")).toHaveText(rupees(409900 + 59900));
  await expect(page.getByTestId("earnings-share")).toHaveText(rupees(409900 + 59900 - cashCommission - upiCommission));
  await expect(page.getByTestId("earnings-holders")).toHaveText(`You collected ${rupees(409900 + 59900)} · GharCare collected ₹0`);
  const rows = page.getByTestId("earnings-job");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(`${rupees(59900)} · UPI to you`); // newest first
  await expect(rows.nth(1)).toContainText(`${rupees(409900)} · Cash`);
  await expect(rows.nth(1).getByTestId("earnings-job-share")).toHaveText(rupees(409900 - cashCommission));
  await expect(page.getByTestId("earnings-chart").getByRole("listitem")).toHaveCount(7);

  // A payout recorded by staff (P7-T06 will write these) shows under Payouts.
  await queryDb("INSERT INTO mechanic_ledger (id, mechanic_id, entry_type, amount_paise, note, created_at) VALUES (UUID(), ?, 'payout', -10000, 'UTR 991', UTC_TIMESTAMP(3))", [mechanicId]);
  await page.reload();
  await expect(page.getByTestId("earnings-settlements")).toContainText("Paid to you");
  await expect(page.getByTestId("earnings-settlements")).toContainText("UTR 991");

  // Period tabs are links; a row opens its job.
  await page.getByRole("link", { name: "This month" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/earnings\?period=month$/);
  await expect(page.getByRole("link", { name: "This month" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("earnings-jobs").filter({ visible: true })).toHaveText("2");
  await page.getByTestId("earnings-job").filter({ visible: true }).nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${jobs[0]}$`));

  await page.goto("/hi/partner/earnings?period=week");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("कमाई");
  await expect(page.getByRole("link", { name: "इस हफ़्ते" })).toHaveAttribute("aria-current", "page");
});
