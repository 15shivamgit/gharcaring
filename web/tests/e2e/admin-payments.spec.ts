import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";

/*
 * AC-T15 (09 §6.5) "done when": finance can find any payment by booking code or Razorpay id in
 * seconds; the export opens correctly in Excel (UTF-8 BOM, CRLF, plain numbers and dates). Also the
 * failed-payment follow-up, the invoice search with re-download and the GST month's CSV.
 */

test.skip(({ isMobile }) => isMobile, "staff work on a computer; run once");

async function financeStaff(): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Payments Finance", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', 'Payments Finance', '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'finance', '[]')", [id]);
  return phone;
}

async function downloadCsv(page: Page, button: string | RegExp): Promise<{ name: string; text: string }> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: button }).click();
  const file = await download;
  return { name: file.suggestedFilename(), text: await readFile((await file.path())!, "utf8") };
}

test("finance finds a payment by booking code or Razorpay id, follows up a failed one, re-downloads the invoice and exports CSVs", async ({ page, browser }) => {
  test.slow();
  const stamp = Date.now().toString(36);
  const rzp = { pay: `pay_E2ePm${stamp}`, order: `order_E2ePm${stamp}` };

  // A completed booking paid online (captured), and an unpaid one whose online payment failed.
  const paid = await seedBooking(browser);
  await queryDb(
    "UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3), total_due_paise = 19900, payment_status = 'paid', updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [paid.id],
  );
  await queryDb(
    "INSERT INTO payments (id, booking_id, amount_paise, method, status, paid_to, razorpay_order_id, razorpay_payment_id, captured_at, created_at) VALUES (?, ?, 19900, 'razorpay', 'captured', 'company', ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
    [randomUUID(), paid.id, rzp.order, rzp.pay],
  );
  const unpaid = await seedBooking(browser);
  await queryDb(
    "INSERT INTO payments (id, booking_id, amount_paise, method, status, paid_to, razorpay_order_id, created_at) VALUES (?, ?, 19900, 'razorpay', 'failed', 'company', ?, UTC_TIMESTAMP(3) - INTERVAL 2 HOUR)",
    [randomUUID(), unpaid.id, `order_E2ePf${stamp}`],
  );
  const codeOf = async (id: string) => (await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]))[0]!.code;
  const [paidCode, unpaidCode] = [await codeOf(paid.id), await codeOf(unpaid.id)];

  await loginWithTestOtp(page, await financeStaff());
  await expect(page).toHaveURL(/\/en\/admin$/);
  // The Finance card says there is something to follow up and links to it.
  await expect(page.getByTestId("finance-payments")).toContainText(/[1-9]\d* to follow up/);

  // The invoice is made on its first download (staff with payment.view may download it).
  expect((await page.request.get(`/api/bookings/${paid.id}/invoice?lang=en`)).status()).toBe(200);
  const [invoice] = await queryDb<{ number: string }>("SELECT number FROM invoices WHERE booking_id = ?", [paid.id]);

  await page.getByRole("complementary").getByRole("link", { name: "Payments" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/payments$/);
  await expect(page.getByRole("heading", { name: "Payments", level: 1 })).toBeVisible();

  // Find it by booking code, then by Razorpay payment id — each a single search.
  const search = page.getByRole("searchbox", { name: "Search" }).filter({ visible: true });
  const rows = page.getByTestId("payment-row").filter({ visible: true });
  for (const q of [paidCode, rzp.pay, rzp.order, invoice!.number]) {
    const started = Date.now();
    await search.fill(q);
    await search.press("Enter");
    await expect(page).toHaveURL(new RegExp(`[?&]q=${encodeURIComponent(q)}(&|$)`));
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(paidCode);
    expect(Date.now() - started, q).toBeLessThan(5_000);
  }
  const row = rows.first();
  await expect(row).toContainText("Online");
  await expect(row).toContainText("Received");
  await expect(row).toContainText(rzp.pay);
  await expect(row).toContainText(rzp.order);
  await expect(row.getByRole("link", { name: invoice!.number })).toHaveAttribute("href", `/api/bookings/${paid.id}/invoice?lang=en`);
  await expect(row.getByTestId("payment-refund")).toHaveAttribute("href", `/en/admin/bookings/${paid.id}#admin-payments`);
  await expect(page.getByTestId("payments-totals").filter({ visible: true })).toHaveText("1 found · ₹199 received · ₹0 refunded");

  // The CSV opens in Excel: BOM, CRLF, fixed columns, plain numbers; no customer phone.
  const csv = await downloadCsv(page, "Download CSV");
  expect(csv.name).toBe("gharcare-payments-search.csv");
  expect(csv.text.startsWith("﻿")).toBe(true);
  const lines = csv.text.slice(1).split("\r\n");
  expect(lines[0]).toBe("payment_id,created_ist,received_ist,booking_code,city,method,paid_to,status,amount_inr,refunded_inr,razorpay_order_id,razorpay_payment_id,invoice_no");
  expect(lines[1]).toMatch(new RegExp(`,\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2},${paidCode},[^,]*,razorpay,company,captured,199\\.00,0\\.00,${rzp.order},${rzp.pay},${invoice!.number.replaceAll("/", "\\/")}$`));
  expect(lines).toHaveLength(3);
  expect(csv.text).not.toContain(paid.phone);
  await expect(page.getByRole("status").filter({ hasText: "Downloaded 1 rows." })).toBeVisible();

  // Follow up: the unpaid booking whose online payment failed.
  await page.getByTestId("payments-tabs").filter({ visible: true }).getByRole("link", { name: "Follow up" }).click();
  await expect(page).toHaveURL(/tab=follow_up$/);
  const follow = page.getByTestId("follow-up-row").filter({ visible: true }).filter({ hasText: unpaidCode });
  await expect(follow).toContainText("Failed");
  await expect(follow).toContainText("Tries: 1");
  await expect(follow.getByRole("link", { name: `Call +91${unpaid.phone}` })).toHaveAttribute("href", `tel:+91${unpaid.phone}`);
  await expect(page.getByTestId("follow-up-row").filter({ visible: true }).filter({ hasText: paidCode })).toHaveCount(0);

  // Invoices: find by number, both PDFs; the GST month's CSV has it.
  await page.getByTestId("payments-tabs").filter({ visible: true }).getByRole("link", { name: "Invoices" }).click();
  await expect(page).toHaveURL(/tab=invoices$/);
  const invoiceSearch = page.getByRole("searchbox", { name: "Search" }).filter({ visible: true });
  await invoiceSearch.fill(invoice!.number);
  await invoiceSearch.press("Enter");
  const invoiceRows = page.getByTestId("invoice-row").filter({ visible: true });
  await expect(invoiceRows).toHaveCount(1);
  await expect(invoiceRows.first()).toContainText(paidCode);
  await expect(invoiceRows.first().getByRole("link", { name: "हिंदी" })).toHaveAttribute("href", `/api/bookings/${paid.id}/invoice?lang=hi`);
  expect((await page.request.get(`/api/bookings/${paid.id}/invoice?lang=hi`)).headers()["content-type"]).toBe("application/pdf");

  const gst = await downloadCsv(page, /^GST CSV · /);
  expect(gst.name).toMatch(/^gharcare-gst-\d{4}-\d{2}\.csv$/);
  const gstLines = gst.text.slice(1).split("\r\n");
  expect(gstLines[0]).toBe(
    "invoice_no,invoice_date,booking_code,service,place_of_supply,seller_gstin,inspection_inr,parts_inr,labour_inr,repair_inr,late_cancel_inr,discount_inr,taxable_value_inr,cgst_inr,sgst_inr,igst_inr,total_inr,payment_method,paid_to,refunded_inr",
  );
  expect(gstLines.find((l) => l.startsWith(`${invoice!.number},`))).toMatch(new RegExp(`^[^,]+,\\d{4}-\\d{2}-\\d{2},${paidCode},AC Repair,10-Bihar,[^,]*,199\\.00,0\\.00,0\\.00,0\\.00,0\\.00,0\\.00,199\\.00,0\\.00,0\\.00,0\\.00,199\\.00,razorpay,company,0\\.00$`, "i"));
});
