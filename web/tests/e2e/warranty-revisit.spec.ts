import { expect, test } from "@playwright/test";
import { bookAc, customerWithAddress, loginWithTestOtp, queryDb } from "./helpers";

/*
 * P8-T13 (FR-C-25 / FR-D-16, 06 §12): a customer asks for a free re-visit of a completed repair
 * (note + day + slot); it waits for staff; staff find it in Warranty re-visits and approve it; the
 * customer sees it approved. Once per repair.
 */

test.skip(({ isMobile }) => isMobile, "two apps in one test; run once");

const DEMO_ADMIN = "9999900001";

test("request a free re-visit; staff approve it; the customer sees each step", async ({ browser }) => {
  test.slow(); // two sign-ins and a booking
  const shop = await browser.newContext();
  const staff = await browser.newContext();
  let revisitId = "";
  try {
    const c = await shop.newPage();
    await customerWithAddress(c);
    const parentId = await bookAc(c);
    const [{ code } = { code: "" }] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [parentId]);

    // Not finished yet: no re-visit card.
    await c.goto(`/en/app/bookings/${parentId}`);
    await expect(c.getByTestId("revisit-card")).toHaveCount(0);

    // A completed repair (set in MySQL; the job loop has its own tests).
    await queryDb("UPDATE booking_offers SET status = 'withdrawn', responded_at = UTC_TIMESTAMP(3) WHERE booking_id = ? AND status = 'offered'", [parentId]);
    await queryDb(
      `UPDATE bookings SET status = 'completed', approved_estimate_paise = 150000, completed_at = UTC_TIMESTAMP(3) - INTERVAL 1 DAY,
         dispatch_retry_at = NULL, updated_at = UTC_TIMESTAMP(3) WHERE id = ?`,
      [parentId],
    );
    await c.goto(`/en/app/bookings/${parentId}`);
    const card = c.getByTestId("revisit-card");
    await expect(card).toContainText("Same problem again?");
    await card.getByRole("link", { name: "Request free re-visit" }).click();
    await expect(c).toHaveURL(new RegExp(`/en/app/bookings/${parentId}/revisit$`));

    // The note first, then a slot.
    const form = c.getByTestId("revisit-form");
    await expect(c.getByTestId("revisit-send")).toBeEnabled();
    await c.getByTestId("revisit-send").click();
    await expect(form.getByRole("alert")).toHaveText("Tell us what's wrong again (at least 10 characters).");
    await form.getByLabel("What's wrong again?").fill("The AC stopped cooling again after a day.");
    await c.getByTestId("revisit-send").click();
    await expect(form.getByRole("alert")).toHaveText("Pick a day and a time.");
    await form.locator('label:has(input[name="revisitSlot"]:not([disabled]))').first().click();
    await c.getByTestId("revisit-send").click();

    await expect(c).toHaveURL(/\/en\/app\/bookings\/[0-9a-f-]{36}\?revisit=1$/);
    revisitId = c.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
    expect(revisitId).not.toBe(parentId);
    await expect(c.getByRole("status").filter({ hasText: "Re-visit requested" })).toBeVisible();
    const banner = c.getByTestId("revisit-banner");
    await expect(banner.getByRole("link", { name: `Free re-visit of ${code}` })).toBeVisible();
    await expect(c.getByTestId("revisit-waiting")).toBeVisible();
    const [{ revisitCode } = { revisitCode: "" }] = await queryDb<{ revisitCode: string }>("SELECT code AS revisitCode FROM bookings WHERE id = ?", [revisitId]);

    // The original links to it, and a second request is refused.
    await c.goto(`/en/app/bookings/${parentId}`);
    await expect(c.getByTestId("revisit-link")).toContainText(`Re-visit ${revisitCode} · waiting for approval`);
    await expect(c.getByTestId("revisit-card")).toHaveCount(0);
    await c.goto(`/en/app/bookings/${parentId}/revisit`);
    await expect(c.getByTestId("revisit-blocked")).toContainText("already been requested");

    // Staff: the badge, the queue, the booking; approve.
    const s = await staff.newPage();
    await loginWithTestOtp(s, DEMO_ADMIN);
    await expect(s).toHaveURL(/\/en\/admin$/);
    await expect(s.getByRole("complementary").getByTestId("revisits-badge")).toBeVisible();
    await s.goto("/en/admin/revisits");
    const rowLink = s.getByTestId("admin-revisits").getByRole("link", { name: revisitCode });
    await expect(rowLink).toBeVisible();
    await rowLink.click();
    await expect(s).toHaveURL(new RegExp(`/en/admin/bookings/${revisitId}$`));
    const panel = s.getByTestId("admin-revisit").filter({ visible: true });
    await expect(panel).toContainText(`Free re-visit of ${code}`);
    await expect(panel).toContainText("Waiting for your decision");
    await panel.getByRole("button", { name: "Approve" }).click();
    await expect(panel).not.toContainText("Waiting for your decision");
    await expect(s.getByTestId("admin-timeline").filter({ visible: true })).toContainText("Re-visit approved");

    // The customer: approved, no longer waiting.
    await c.goto(`/en/app/bookings/${revisitId}`);
    await expect(c.getByTestId("booking-timeline")).toContainText("Free re-visit approved");
    await expect(c.getByTestId("revisit-waiting")).toHaveCount(0);
  } finally {
    // Leave no pending booking behind for other tests' dispatch.
    if (revisitId) {
      await queryDb("UPDATE booking_offers SET status = 'withdrawn', responded_at = UTC_TIMESTAMP(3) WHERE booking_id = ? AND status = 'offered'", [revisitId]);
      await queryDb("UPDATE bookings SET status = 'cancelled', dispatch_retry_at = NULL WHERE id = ? AND status = 'pending'", [revisitId]);
    }
    await shop.close();
    await staff.close();
  }
});
