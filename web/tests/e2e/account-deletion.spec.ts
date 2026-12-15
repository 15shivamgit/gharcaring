import { expect, test } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P8-T02 (guides/05 §5.1) "done when": the deletion flow end to end — blocked by an unfinished
 * booking, deleted (signed out), restored by signing in again, deleted again and erased by the
 * daily cron after 30 days; the same number then signs up as a new user. Plus the partner screen,
 * the public web link for Play and the staff JSON export.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const DEMO_ADMIN = "9999900001";

const profileOf = async (phone: string) =>
  (await queryDb<{ id: string; deleted_at: Date | null; anonymised_at: Date | null; full_name: string }>(
    "SELECT id, deleted_at, anonymised_at, full_name FROM profiles WHERE phone = ?",
    [`+91${phone}`],
  ))[0];

test("customer: blocked by a booking, delete, restore, delete again, erased after 30 days", async ({ page, browser, request }) => {
  test.slow(); // a booking by a fresh customer first
  const { id: bookingId, phone } = await seedBooking(browser);

  await loginWithTestOtp(page, phone);
  await page.goto("/en/app/profile");
  await page.getByTestId("delete-account-link").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/en\/app\/profile\/delete$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Delete my account");
  const blocked = page.getByTestId("delete-blocked").filter({ visible: true });
  await expect(blocked).toContainText("You have a booking that isn't finished yet");
  await expect(blocked.getByRole("link", { name: "Open the booking" })).toHaveAttribute("href", `/en/app/bookings/${bookingId}`);
  await expect(page.getByTestId("delete-account-form")).toHaveCount(0);

  // Finished → the form; delete.
  await queryDb("UPDATE bookings SET status = 'cancelled', cancelled_by = 'customer', cancelled_at = UTC_TIMESTAMP(3) WHERE id = ?", [bookingId]);
  await page.reload();
  const form = page.getByTestId("delete-account-form").filter({ visible: true });
  await form.getByRole("checkbox", { name: "I understand. Delete my account." }).check();
  await form.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/\/en\/account-deleted$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account is deleted");
  expect((await profileOf(phone))!.deleted_at).not.toBeNull();

  // Signed out: the app asks to log in.
  await page.goto("/en/app");
  await expect(page).toHaveURL(/\/en\/login/);

  // Signing in again within 30 days offers to restore it.
  await loginWithTestOtp(page, phone);
  await expect(page).toHaveURL(/\/en\/login\/restore$/);
  await expect(page.getByTestId("restore-date")).toContainText("It will be erased on");
  await page.goto("/en/app/bookings"); // nothing else opens meanwhile
  await expect(page).toHaveURL(/\/en\/login\/restore$/);
  await page.getByRole("button", { name: "Restore my account" }).click();
  await expect(page).toHaveURL(/\/en\/app$/);
  expect((await profileOf(phone))!.deleted_at).toBeNull();

  // Delete again; 31 days later the cron erases it.
  await page.goto("/en/app/profile/delete");
  const again = page.getByTestId("delete-account-form").filter({ visible: true });
  await again.getByRole("checkbox").check();
  await again.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/\/en\/account-deleted$/);
  const { id } = (await profileOf(phone))!;
  await queryDb("UPDATE profiles SET deleted_at = UTC_TIMESTAMP(3) - INTERVAL 31 DAY WHERE id = ?", [id]);

  expect((await request.get("/api/cron/anonymise-deleted-users")).status()).toBe(401);
  const run = await request.get("/api/cron/anonymise-deleted-users", { headers: { "x-cron-secret": CRON_SECRET } });
  expect(run.status()).toBe(200);
  expect((await run.json()).anonymised).toBeGreaterThanOrEqual(1);
  const [erased] = await queryDb<{ full_name: string; anonymised_at: Date | null; phone: string }>("SELECT full_name, anonymised_at, phone FROM profiles WHERE id = ?", [id]);
  expect(erased).toMatchObject({ full_name: "Deleted user" });
  expect(erased!.anonymised_at).not.toBeNull();
  expect(erased!.phone).toMatch(/^[0-9a-f]{64}$/);
  const [b] = await queryDb<{ status: string; line1: string }>("SELECT status, JSON_UNQUOTE(JSON_EXTRACT(address_snapshot, '$.line1')) AS line1 FROM bookings WHERE id = ?", [bookingId]);
  expect(b).toEqual({ status: "cancelled", line1: "" });

  // The number is free again: it signs up as a new user.
  await loginWithTestOtp(page, phone);
  await expect(page).toHaveURL(/\/en\/login\/role/);
});

test("partner: Delete my account from the profile", async ({ page }) => {
  await approvedPartner(page);
  await page.goto("/en/partner/profile");
  await page.getByTestId("delete-account-link").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/en\/partner\/delete-account$/);
  await expect(page.getByText("bank details and documents")).toBeVisible();
  const form = page.getByTestId("delete-account-form").filter({ visible: true });
  await form.getByRole("checkbox").check();
  await form.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/\/en\/account-deleted$/);
  await page.goto("/en/partner");
  await expect(page).toHaveURL(/\/en\/login/);
});

test("the public web link explains it and leads to sign-in", async ({ page }) => {
  await page.goto("/en/delete-account");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Delete your GharCare account");
  await expect(page.getByRole("heading", { name: "What we erase" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What we keep" })).toBeVisible();
  await expect(page.getByRole("link", { name: "I'm a GharCare partner" })).toHaveAttribute("href", "/en/login?next=%2Fen%2Fpartner%2Fdelete-account");
  await page.getByRole("link", { name: "I use the GharCare app" }).click();
  await expect(page).toHaveURL(/\/en\/login\?next=%2Fen%2Fapp%2Fprofile%2Fdelete$/);
});

test("staff: Download data (JSON) on the customer page", async ({ page, browser, isMobile }) => {
  test.skip(isMobile, "the desktop admin console; run once");
  test.slow();
  const { phone } = await seedBooking(browser);
  const { id } = (await profileOf(phone))!;
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.goto(`/en/admin/customers/${id}`);
  const button = page.getByTestId("user-data-export").filter({ visible: true });
  await expect(button).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^gharcare-data-${id}-\\d{4}-\\d{2}-\\d{2}\\.json$`));
  const json = JSON.parse(await (await import("node:fs/promises")).readFile((await download.path())!, "utf8"));
  expect(json.account.phone).toBe(`+91${phone}`);
  expect(json.bookings).toHaveLength(1);
  await expect(page.getByText("Downloaded.")).toBeVisible();
});
