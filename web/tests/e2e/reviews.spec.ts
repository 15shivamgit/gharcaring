import { expect, test, type Browser } from "@playwright/test";
import { approvedPartner, bookAc, customerWithAddress, loginWithTestOtp, queryDb } from "./helpers";

/*
 * P6-T07: the review loop (FR-C-19, FR-M-15, 06 §14) — a completed visit asks for a rating on
 * the customer home, the rate page takes stars, tags and a comment, the booking and the
 * technician card show it, the technician reads it under Profile → Ratings & reviews, and staff
 * hiding it takes it out of the average (and showing it puts it back).
 */

test.skip(({ isMobile }) => isMobile, "three apps in one test; run once");

const DEMO_ADMIN = "9999900001";

async function context(browser: Browser) {
  const ctx = await browser.newContext();
  return { ctx, page: await ctx.newPage() };
}

test("rate a completed visit; the technician sees it; staff hide and show it again", async ({ browser }) => {
  test.slow(); // three sign-ins and a booking
  const tech = await context(browser);
  const shop = await context(browser);
  const staff = await context(browser);
  try {
    // A technician, and a customer whose booking they completed (set in MySQL; the job loop has its own test).
    const mechanicId = await approvedPartner(tech.page, "Raju Sharma");
    await customerWithAddress(shop.page);
    const bookingId = await bookAc(shop.page);
    await queryDb(
      `UPDATE bookings SET mechanic_id = ?, status = 'completed', assigned_at = UTC_TIMESTAMP(3) - INTERVAL 2 HOUR,
         completed_at = UTC_TIMESTAMP(3) - INTERVAL 10 MINUTE, updated_at = UTC_TIMESTAMP(3) WHERE id = ?`,
      [mechanicId, bookingId],
    );

    // Customer home: "How was your visit?" → the rate page.
    const c = shop.page;
    await c.goto("/en/app");
    const prompt = c.getByTestId("rate-prompt");
    await expect(prompt).toContainText("Rate Raju Sharma for AC Repair.");
    await prompt.getByRole("link", { name: "Rate now" }).click();
    await expect(c).toHaveURL(new RegExp(`/en/app/bookings/${bookingId}/review$`));
    await expect(c.getByRole("heading", { name: "Rate your technician" })).toBeVisible();

    // Stars first, then the tags for them, a comment, send.
    await c.getByRole("button", { name: "Submit rating" }).click();
    await expect(c.getByText("Choose 1 to 5 stars first.")).toBeVisible();
    await c.getByRole("radio", { name: "2 of 5 stars · Bad" }).check({ force: true });
    await expect(c.getByText("What went wrong?")).toBeVisible();
    await c.getByRole("radio", { name: "4 of 5 stars · Good" }).check({ force: true });
    await expect(c.getByText("What went well?")).toBeVisible();
    await c.getByRole("checkbox", { name: "Punctual" }).check({ force: true });
    await c.getByLabel("Anything else? (optional)").fill("Fixed the cooling quickly");
    await c.getByRole("button", { name: "Submit rating" }).click();

    // The booking says thanks and shows the rating; the technician card shows the new average.
    await expect(c).toHaveURL(new RegExp(`/en/app/bookings/${bookingId}\\?rated=1$`));
    await expect(c.getByText("Thank you for rating!", { exact: false })).toBeVisible();
    const mine = c.getByTestId("booking-rating");
    await expect(mine.getByTestId("stars")).toHaveAttribute("data-rating", "4");
    await expect(mine).toContainText("Punctual");
    await expect(mine).toContainText("Fixed the cooling quickly");
    await expect(c.getByTestId("mechanic-card")).toContainText("4.0 · 1");
    const [row] = await queryDb<{ rating: number; rating_avg: string; rating_count: number }>(
      "SELECT r.rating, m.rating_avg, m.rating_count FROM reviews r JOIN mechanics m ON m.id = r.mechanic_id WHERE r.booking_id = ?",
      [bookingId],
    );
    expect(row).toMatchObject({ rating: 4, rating_count: 1 });
    expect(Number(row!.rating_avg)).toBe(4);

    // Rated: no more home card, and the rate page shows what they gave.
    await c.goto("/en/app");
    await expect(c.getByTestId("rate-prompt")).toHaveCount(0);
    await c.goto(`/en/app/bookings/${bookingId}/review`);
    await expect(c.getByTestId("own-review")).toContainText("Good");
    await expect(c.getByRole("button", { name: "Submit rating" })).toHaveCount(0);

    // Technician: Profile → Ratings & reviews, without the customer's name.
    const m = tech.page;
    await m.goto("/en/partner/profile");
    const link = m.getByTestId("reviews-link");
    await expect(link).toContainText("★ 4.0 from 1 ratings");
    await link.click();
    await expect(m).toHaveURL(/\/en\/partner\/profile\/reviews$/);
    const review = m.getByTestId("partner-review").filter({ visible: true });
    await expect(review).toHaveCount(1);
    await expect(review).toContainText("Fixed the cooling quickly");
    await expect(review).toContainText("AC Repair");
    await expect(m.getByText("Ravi Kumar")).toHaveCount(0);

    // Staff hide it: it stops counting everywhere; show puts it back.
    const s = staff.page;
    await loginWithTestOtp(s, DEMO_ADMIN);
    await expect(s).toHaveURL(/\/en\/admin$/);
    await s.goto(`/en/admin/partners/${mechanicId}`);
    const item = s.getByTestId("admin-review");
    await expect(item).toContainText("Fixed the cooling quickly");
    await item.getByRole("button", { name: "Hide" }).click();
    await s.getByLabel("Reason (optional)").fill("Test of moderation");
    await s.getByRole("button", { name: "Hide review" }).click();
    await expect(s.getByTestId("admin-review")).toHaveAttribute("data-hidden", "true");
    await expect(s.getByText("No ratings yet.")).toBeVisible();

    await m.reload();
    await expect(m.getByTestId("partner-review").filter({ visible: true })).toHaveCount(0);
    await expect(m.getByTestId("reviews-summary")).toContainText("No ratings yet");
    await c.goto(`/en/app/bookings/${bookingId}`);
    await expect(c.getByTestId("booking-rating")).toContainText("GharCare has hidden this rating");
    await expect(c.getByTestId("mechanic-card")).toContainText("New");

    await s.getByTestId("admin-review").getByRole("button", { name: "Show" }).click();
    await expect(s.getByTestId("admin-review")).toHaveAttribute("data-hidden", "false");
    await expect(s.getByText("★ 4.0 from 1 ratings")).toBeVisible();
    const audit = await queryDb<{ action: string }>("SELECT action FROM admin_audit_log WHERE target_table = 'reviews' AND target_id = ? ORDER BY id", [bookingId]);
    expect(audit.map((a) => a.action)).toEqual(["review.hide", "review.unhide"]);
  } finally {
    await Promise.all([tech.ctx.close(), shop.ctx.close(), staff.ctx.close()]);
  }
});
