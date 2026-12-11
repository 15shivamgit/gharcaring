import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * P7-T06 (09 §6.5) "done when": a weekly payout run for 20 partners is done and recorded in under
 * 10 minutes. Finance staff open Payouts, mark each partner paid with a reference, collect from a
 * partner who kept cash, and every payout is in the ledger with the right sign. The partners and
 * their ledger are set in MySQL; jobs 10 days old always fall before the default cut-off.
 */

test.skip(({ isMobile }) => isMobile, "staff work on a computer; run once");

const RUN = `Run${randomUUID().slice(0, 8)}`;

/** Like formatINR: "₹1,234". */
const rupees = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

async function person(role: "admin" | "mechanic", name: string): Promise<{ id: string; phone: string }> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, name, `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, ?, ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, role, name]);
  return { id, phone };
}

/** An approved partner in Begusarai with a job 10 days ago: `earned` in, `commission` out, and `kept` if they kept the cash. */
async function partnerWithJob(name: string, earned: number, commission: number, kept = 0): Promise<string> {
  const { id } = await person("mechanic", name);
  await queryDb("INSERT INTO mechanics (id, status, languages, base_city, upi_id) VALUES (?, 'approved', ?, 'Begusarai', ?)", [id, JSON.stringify(["hi"]), `${id.slice(0, 8)}@okaxis`]);
  const entries: [string, number][] = [
    ["job_earning", earned],
    ["commission", -commission],
  ];
  if (kept) entries.push(["collected", -kept]);
  for (const [type, amount] of entries) {
    await queryDb("INSERT INTO mechanic_ledger (id, mechanic_id, entry_type, amount_paise, note, created_at) VALUES (?, ?, ?, ?, NULL, UTC_TIMESTAMP(3) - INTERVAL 10 DAY)", [
      randomUUID(),
      id,
      type,
      amount,
    ]);
  }
  return id;
}

test("a weekly payout run for 20 partners is recorded in under 10 minutes", async ({ page }) => {
  test.setTimeout(12 * 60_000);
  const staff = await person("admin", `${RUN} Finance`);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'finance', '[]')", [staff.id]);
  // 20 partners GharCare owes (₹1,000 … ₹2,900 less 20%), one who kept ₹1,500 cash (owes ₹300).
  const owed = new Map<string, number>();
  for (let i = 0; i < 20; i++) {
    const earned = 100_000 + i * 10_000;
    const id = await partnerWithJob(`${RUN} Partner ${String(i + 1).padStart(2, "0")}`, earned, earned / 5);
    owed.set(id, earned - earned / 5);
  }
  const cash = await partnerWithJob(`${RUN} Cash Keeper`, 150_000, 30_000, 150_000);
  const totalOwed = [...owed.values()].reduce((s, v) => s + v, 0);

  await loginWithTestOtp(page, staff.phone);
  await expect(page).toHaveURL(/\/en\/admin$/);
  // The Finance card links to the run; the menu has Payouts.
  await expect(page.getByTestId("finance-payouts")).toBeVisible();
  await page.getByRole("complementary").getByRole("link", { name: "Payouts" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/payouts$/);
  await expect(page.getByRole("heading", { name: "Payouts", level: 1 })).toBeVisible();

  const started = Date.now();
  await page.getByRole("searchbox", { name: "Search" }).fill(RUN);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(new RegExp(`q=${RUN}`));
  const rows = page.getByTestId("payout-row").filter({ visible: true });
  await expect(rows).toHaveCount(20);
  await expect(page.getByTestId("payouts-summary").filter({ visible: true }).locator("span")).toHaveText([`To pay: 20 · ${rupees(totalOwed)}`, "To collect: 1 · ₹300"]);
  // Biggest first.
  await expect(rows.first().getByTestId("payout-partner")).toHaveText(`${RUN} Partner 20`);
  await expect(rows.first().getByTestId("payout-due")).toHaveText(rupees(232_000));

  // A missing reference is pointed out; then each partner is marked paid in full and leaves the list.
  await rows.first().getByTestId("payout-submit").click();
  await expect(rows.first().getByText("Enter the bank / UPI reference")).toBeVisible();
  for (let left = 20; left > 0; left--) {
    const row = rows.first();
    await row.getByTestId("payout-reference").fill(`UTR${RUN}${left}`);
    await row.getByTestId("payout-submit").click();
    await expect(rows).toHaveCount(left - 1);
  }
  await expect(page.getByTestId("payouts-empty").filter({ visible: true })).toHaveText(/^Nothing to pay for jobs up to /);

  // The partner who kept cash: To collect, a part payment first, then the rest.
  await page.getByRole("link", { name: "To collect" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first().getByTestId("payout-due")).toHaveText("₹300");
  await rows.first().getByTestId("payout-amount").fill("100");
  await rows.first().getByTestId("payout-reference").fill(`CASH${RUN}a`);
  await rows.first().getByRole("button", { name: "Mark received" }).click();
  await expect(rows.first().getByTestId("payout-due")).toHaveText("₹200");
  await rows.first().getByTestId("payout-reference").fill(`CASH${RUN}b`);
  await rows.first().getByRole("button", { name: "Mark received" }).click();
  await expect(page.getByTestId("payouts-empty").filter({ visible: true })).toHaveText(/^Nothing to collect for jobs up to /);
  const took = Date.now() - started;
  expect(took).toBeLessThan(10 * 60_000);
  console.log(`payout run for 21 partners: ${Math.round(took / 1000)} s`);

  // Recent payouts name the staff member; the ledger has one payout per partner with the right sign.
  const recent = page.getByTestId("payouts-recent").filter({ visible: true });
  await expect(recent.getByRole("row", { name: new RegExp(`${RUN} Cash Keeper Received from partner ₹200`) })).toBeVisible();
  await expect(recent).toContainText(`${RUN} Finance`);
  const payouts = await queryDb<{ mechanic_id: string; amount_paise: number; created_by: string }>(
    `SELECT l.mechanic_id, l.amount_paise, l.created_by FROM mechanic_ledger l JOIN profiles p ON p.id = l.mechanic_id WHERE l.entry_type = 'payout' AND p.full_name LIKE ?`,
    [`${RUN} %`],
  );
  expect(payouts).toHaveLength(22);
  expect(payouts.every((r) => r.created_by === staff.id)).toBe(true);
  for (const [id, amount] of owed) expect(payouts.filter((r) => r.mechanic_id === id).map((r) => r.amount_paise)).toEqual([-amount]);
  expect(
    payouts
      .filter((r) => r.mechanic_id === cash)
      .map((r) => r.amount_paise)
      .sort(),
  ).toEqual([10_000, 20_000]);
  const [audits] = await queryDb<{ n: number }>("SELECT COUNT(*) AS n FROM admin_audit_log WHERE admin_id = ? AND action = 'payout.record'", [staff.id]);
  expect(Number(audits!.n)).toBe(22);
});
