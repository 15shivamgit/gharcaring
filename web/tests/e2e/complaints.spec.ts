import { expect, test, type Page } from "@playwright/test";
import { bookAc, customerWithAddress, loginWithTestOtp, queryDb } from "./helpers";

/*
 * P8-T03 (06 §15): a customer reports a problem with a completed visit (category, text, a photo);
 * staff find it on the dashboard and in Complaints, start and resolve it with a note; the customer
 * sees each step and what was done on their booking. One complaint per booking.
 */

test.skip(({ isMobile }) => isMobile, "two apps in one test; run once");

const DEMO_ADMIN = "9999900001";

async function picture(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#123b69";
    ctx.fillRect(0, 0, 1600, 1200);
    ctx.fillStyle = "#f28c20";
    ctx.fillRect(300, 300, 1000, 600);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  return Buffer.from(base64, "base64");
}

test("report a problem with a visit; staff start and resolve it; the customer sees the steps and the note", async ({ browser }) => {
  test.slow(); // two sign-ins and a booking
  const shop = await browser.newContext();
  const staff = await browser.newContext();
  try {
    const c = await shop.newPage();
    await customerWithAddress(c);
    const bookingId = await bookAc(c);
    const [{ code } = { code: "" }] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [bookingId]);

    // Not finished yet: no report card, and the report screen says why.
    await c.goto(`/en/app/bookings/${bookingId}`);
    await expect(c.getByTestId("report-card")).toHaveCount(0);
    await c.goto(`/en/app/bookings/${bookingId}/report`);
    await expect(c.getByTestId("report-blocked")).toContainText("once the visit is completed");

    // Completed (set in MySQL; the job loop has its own test): "Report a problem" on the booking.
    await queryDb(
      `UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3) - INTERVAL 1 HOUR, updated_at = UTC_TIMESTAMP(3) WHERE id = ?`,
      [bookingId],
    );
    await c.goto(`/en/app/bookings/${bookingId}`);
    await c.getByTestId("report-card").getByRole("link", { name: "Report a problem" }).click();
    await expect(c).toHaveURL(new RegExp(`/en/app/bookings/${bookingId}/report$`));
    const form = c.getByTestId("report-form");
    await expect(c.getByTestId("report-send")).toBeEnabled();

    // Category first, then 10 characters; a photo is shrunk before it's sent.
    await c.getByTestId("report-send").click();
    await expect(form.getByRole("alert")).toHaveText("Choose what went wrong.");
    await form.getByRole("radio", { name: "Something was damaged" }).check();
    await form.getByLabel("Tell us what happened").fill("Scratched");
    await c.getByTestId("report-send").click();
    await expect(form.getByRole("alert")).toHaveText("Write at least 10 characters about what happened.");
    await form.getByLabel("Tell us what happened").fill("The technician scratched the side of the AC unit.");
    await form.getByLabel("Add photo").setInputFiles({ name: "scratch.png", mimeType: "image/png", buffer: await picture(c) });
    const thumb = form.getByTestId("complaint-photo");
    await expect(thumb).toHaveCount(1);
    expect(Number(await thumb.getAttribute("data-bytes"))).toBeLessThanOrEqual(400 * 1024);
    await c.getByTestId("report-send").click();

    await expect(c).toHaveURL(new RegExp(`/en/app/bookings/${bookingId}\\?reported=1$`));
    await expect(c.getByRole("status").filter({ hasText: "We've got your complaint" })).toBeVisible();
    const card = c.getByTestId("complaint-card");
    await expect(card.getByTestId("complaint-status")).toHaveText("Received");
    await expect(c.getByTestId("report-card")).toHaveCount(0);
    await card.getByText("What you told us").click();
    await expect(card).toContainText("The technician scratched the side of the AC unit.");
    await expect(card.getByRole("img", { name: "Your photo 1" })).toHaveJSProperty("complete", true);
    expect(await card.getByRole("img", { name: "Your photo 1" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    // One per booking.
    await c.goto(`/en/app/bookings/${bookingId}/report`);
    await expect(c.getByTestId("report-blocked")).toContainText("already reported");

    // Staff: the badge and dashboard line, then the complaint in the list.
    const s = await staff.newPage();
    await loginWithTestOtp(s, DEMO_ADMIN);
    await expect(s).toHaveURL(/\/en\/admin$/);
    await expect(s.getByRole("complementary").getByTestId("complaints-badge")).toBeVisible();
    await expect(s.getByTestId("attention-complaints")).toBeVisible();
    await s.goto("/en/admin/complaints");
    const row = s.getByTestId("admin-complaints").getByRole("row").filter({ hasText: code });
    await expect(row).toContainText("Damage");
    await expect(row).toContainText("Open");
    await row.getByRole("link", { name: code }).click();
    await expect(s).toHaveURL(/\/en\/admin\/complaints\/[0-9a-f-]{36}$/);
    const page = s.locator("main").filter({ visible: true });
    await expect(page.getByTestId("complaint-description")).toHaveText("The technician scratched the side of the AC unit.");
    await expect(page.getByTestId("complaint-photos").getByRole("img")).toHaveCount(1);

    // Start, then resolve with a note for the customer.
    const actions = page.getByTestId("complaint-actions");
    await actions.getByRole("button", { name: "Start working on it" }).click();
    await expect(page.getByTestId("complaint-admin-status")).toHaveText("In progress");
    await actions.getByLabel("Internal note").fill("Called the technician, he agreed to pay.");
    await actions.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByTestId("complaint-timeline")).toContainText("Called the technician, he agreed to pay.");
    await actions.getByLabel("Note for the customer").fill("We have refunded ₹500 for the damage.");
    await actions.getByRole("button", { name: "Resolve" }).click();
    await expect(page.getByTestId("complaint-admin-status")).toHaveText("Resolved");
    await expect(page.getByTestId("complaint-admin-resolution")).toContainText("We have refunded ₹500 for the damage.");
    await expect(actions.getByRole("button", { name: "Reopen" })).toBeVisible();

    // The admin booking page links to it.
    await s.goto(`/en/admin/bookings/${bookingId}`);
    await expect(s.getByTestId("admin-booking-complaint")).toHaveText("Complaint: Resolved");

    // Customer: every step done and what was done; internal notes never show.
    await c.goto(`/en/app/bookings/${bookingId}`);
    await expect(card.getByTestId("complaint-status")).toHaveText("Resolved");
    await expect(card.getByTestId("complaint-resolution")).toContainText("We have refunded ₹500 for the damage.");
    await expect(card).not.toContainText("Called the technician");
    const [notices] = await queryDb<{ n: number }>(
      "SELECT COUNT(*) AS n FROM notifications WHERE booking_id = ? AND type IN ('complaint_received', 'complaint_in_progress', 'complaint_resolved')",
      [bookingId],
    );
    expect(Number(notices!.n)).toBe(3);
  } finally {
    await shop.close();
    await staff.close();
  }
});
