import { randomUUID } from "node:crypto";
import { expect, request, test, type Browser, type Page } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking, unusedTestNumber } from "./helpers";

/*
 * P7-T07 (FR-C-20) "done when": the invoice PDF shows Hindi and English with embedded fonts and is
 * under 200 KB. The partner records the cash on the phone; the booking is then paid and has its
 * invoice; the customer downloads it in English and Hindi; staff with payment.view open it from the
 * admin booking page; nobody else gets it.
 */

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone; run once");

const MAX_BYTES = 200 * 1024;

async function customerOn(browser: Browser, phone: string, path: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, phone, path);
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  return { context, page };
}

/** The PDF at `href` with the page's session: checked and returned. */
async function pdfFrom(page: Page, href: string, fileName: string) {
  const response = await page.request.get(href);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/pdf");
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(response.headers()["content-disposition"]).toBe(`inline; filename="${fileName}"`);
  const body = await response.body();
  expect(body.subarray(0, 5).toString()).toBe("%PDF-");
  expect(body.byteLength).toBeLessThan(MAX_BYTES);
  // Fonts embedded as subsets (ABCDEF+Name).
  const fonts = [...new Set(body.toString("latin1").match(/\/BaseFont \/[A-Z]{6}\+[\w-]+/g)?.map((f) => f.split("+")[1]))];
  return { body, fonts };
}

test("the customer downloads the invoice in English and Hindi; finance staff open it; others get 404", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page);
  const { id, phone } = await seedBooking(browser);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, assigned_at = UTC_TIMESTAMP(3), started_at = UTC_TIMESTAMP(3), status = 'completed', completed_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [mechanicId, id],
  );

  // Not paid yet: no invoice for anyone.
  const anonymous = await request.newContext({ baseURL: test.info().project.use.baseURL });
  expect((await anonymous.get(`/api/bookings/${id}/invoice`)).status()).toBe(404);

  // The partner records the inspection fee in cash.
  await page.goto(`/en/partner/jobs/${id}`);
  await page.getByTestId("job-action").filter({ visible: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio", { name: /^Cash/ }).check();
  await page.getByTestId("collect-confirm").click();
  await expect(page.getByTestId("job-status-line")).toHaveText("Job completed. Collected ₹199.");

  const [invoice] = await queryDb<{ number: string; amount_paise: number }>("SELECT number, amount_paise FROM invoices WHERE booking_id = ?", [id]);
  expect(invoice!.number).toMatch(/^GC\/INV\/\d{4}-\d{2}\/\d{5}$/);
  expect(invoice!.amount_paise).toBe(19900);
  const fileName = `${invoice!.number.replaceAll("/", "-")}.pdf`;

  const customer = await customerOn(browser, phone, `/en/app/bookings/${id}`);
  try {
    const actions = customer.page.getByTestId("invoice-actions");
    await expect(actions.getByTestId("invoice-number")).toHaveText(`Invoice ${invoice!.number}`);
    const download = actions.getByTestId("invoice-download");
    await expect(download).toHaveText("Download invoice (PDF)");
    await expect(download).toHaveAttribute("href", `/api/bookings/${id}/invoice?lang=en`);
    const en = await pdfFrom(customer.page, `/api/bookings/${id}/invoice?lang=en`, fileName);
    // The customer's address is Hindi-free, but the Latin fonts are there; Hindi below.
    expect(en.fonts).toEqual(expect.arrayContaining(["NotoSans-Regular", "NotoSans-Bold"]));
    // Made once, then served from the private folder: the same bytes.
    expect((await pdfFrom(customer.page, `/api/bookings/${id}/invoice?lang=en`, fileName)).body.equals(en.body)).toBe(true);

    await customer.page.goto(`/hi/app/bookings/${id}`);
    const hiDownload = customer.page.getByTestId("invoice-download").filter({ visible: true });
    await expect(hiDownload).toHaveText("इनवॉइस डाउनलोड करें (PDF)");
    await expect(hiDownload).toHaveAttribute("href", `/api/bookings/${id}/invoice?lang=hi`);
    const hi = await pdfFrom(customer.page, `/api/bookings/${id}/invoice?lang=hi`, fileName);
    expect(hi.fonts).toEqual(expect.arrayContaining(["NotoSans-Regular", "NotoSansDevanagari-Regular", "NotoSansDevanagari-Bold"]));
    console.log(`invoice PDF: en ${en.body.byteLength} B, hi ${hi.body.byteLength} B`);
  } finally {
    await customer.context.close();
  }

  // Signed out: the same 404 as an unknown booking.
  expect((await anonymous.get(`/api/bookings/${id}/invoice`)).status()).toBe(404);
  await anonymous.dispose();
  // The partner isn't the customer and isn't staff.
  expect((await page.request.get(`/api/bookings/${id}/invoice`)).status()).toBe(404);

  // Finance staff: the admin booking page has the number and both PDFs.
  const staffPhone = await unusedTestNumber();
  const staffId = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [staffId, "Invoice Finance", `${staffPhone}@test.gharcare.invalid`, `+91${staffPhone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', 'Invoice Finance', '2026-12-01', UTC_TIMESTAMP(3))", [staffId, `+91${staffPhone}`]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'finance', '[]')", [staffId]);
  const staff = await customerOn(browser, staffPhone, "/en/admin");
  try {
    await staff.page.goto(`/en/admin/bookings/${id}`);
    const block = staff.page.getByTestId("admin-invoice").filter({ visible: true });
    await expect(block).toContainText(invoice!.number);
    await expect(block.getByRole("link", { name: "हिंदी PDF" })).toHaveAttribute("href", `/api/bookings/${id}/invoice?lang=hi`);
    await pdfFrom(staff.page, `/api/bookings/${id}/invoice?lang=hi`, fileName);
  } finally {
    await staff.context.close();
  }
});
