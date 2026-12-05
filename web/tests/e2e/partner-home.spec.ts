import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, queryDb, randomTestNumber, seedBooking } from "./helpers";

/*
 * P3-T06: an approved partner's Online/Offline switch persists; partner home shows today's
 * numbers and the next job; My jobs splits Today / Upcoming / Completed. The partner is approved
 * and the job assigned in the database (P3-T05 and dispatch have their own tests).
 */

const TODAY_IST = "DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30'))";

async function approvedPartner(page: Page): Promise<string> {
  const phone = randomTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, "Raju Sharma");
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  await queryDb("UPDATE mechanics SET status = 'approved', submitted_at = NOW(3), reviewed_at = NOW(3), base_city = 'Begusarai' WHERE id = ?", [row!.id]);
  return row!.id;
}

const isOnlineInDb = async (id: string) => Number((await queryDb<{ v: number }>("SELECT is_online AS v FROM mechanics WHERE id = ?", [id]))[0]!.v);

test("the online switch persists across reloads and in the database", async ({ page }) => {
  const id = await approvedPartner(page);
  await page.goto("/en/partner");
  const toggle = page.getByRole("switch", { name: "Online" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("online-state")).toHaveText("You're offline");

  await toggle.click(); // waits until hydrated (disabled before)
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("online-state")).toHaveText("You're online");
  await expect.poll(() => isOnlineInDb(id)).toBe(1);
  await page.reload();
  await expect(page.getByRole("switch", { name: "Online" })).toHaveAttribute("aria-checked", "true");

  await page.getByRole("switch", { name: "Online" }).click();
  await expect(page.getByTestId("online-state")).toHaveText("You're offline");
  await expect.poll(() => isOnlineInDb(id)).toBe(0);

  await page.goto("/hi/partner");
  await expect(page.getByRole("switch", { name: "ऑनलाइन" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("online-state")).toHaveText("आप ऑफ़लाइन हैं");
});

test("home and My jobs follow an assigned job from today to completed, and upcoming", async ({ page, browser }) => {
  test.slow();
  const id = await approvedPartner(page);
  await page.goto("/en/partner");
  await expect(page.getByTestId("no-next-job")).toBeVisible();
  await expect(page.getByTestId("today-jobs")).toHaveText("0");

  // A job for today, 3–6 PM, assigned to them.
  const { id: bookingId } = await seedBooking(browser);
  await queryDb(`UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), scheduled_date = ${TODAY_IST}, time_slot = '15_18' WHERE id = ?`, [
    id,
    bookingId,
  ]);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Next job" })).toBeVisible();
  await expect(page.getByTestId("next-job")).toContainText("AC Repair");
  await expect(page.getByTestId("next-job")).toContainText("Today · 3 – 6 PM");
  await expect(page.getByTestId("next-job")).toContainText("Vishnupur");
  await expect(page.getByTestId("today-jobs")).toHaveText("1");

  await page.getByRole("link", { name: "See all jobs" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/jobs$/);
  await expect(page.getByRole("link", { name: /Today/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("jobs-count-today")).toHaveText("1");
  await expect(page.getByTestId("jobs-list").getByTestId("job-card")).toHaveCount(1);

  // Completed today: counted and summed on home, listed under Completed.
  await queryDb("UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3), total_due_paise = 49900 WHERE id = ?", [bookingId]);
  await page.getByRole("link", { name: /Completed/ }).click();
  await expect(page).toHaveURL(/\?tab=completed$/);
  // Next keeps visited pages mounted but hidden (cacheComponents), so look at the visible card only.
  await expect(page.getByTestId("job-card").filter({ visible: true })).toContainText("Collected ₹499");
  await page.goto("/en/partner");
  await expect(page.getByTestId("today-done")).toHaveText("1");
  await expect(page.getByTestId("today-collected")).toHaveText("₹499");
  await expect(page.getByTestId("no-next-job")).toBeVisible();

  // Moved to tomorrow and open again: Upcoming.
  await queryDb(`UPDATE bookings SET status = 'assigned', completed_at = NULL, scheduled_date = DATE_ADD(${TODAY_IST}, INTERVAL 1 DAY), time_slot = '09_12' WHERE id = ?`, [bookingId]);
  await page.goto("/en/partner/jobs?tab=upcoming");
  await expect(page.getByTestId("jobs-count-upcoming")).toHaveText("1");
  await expect(page.getByTestId("job-card").filter({ visible: true })).toContainText("Tomorrow · 9 AM – 12 PM");
  await page.getByRole("link", { name: /Today/ }).click();
  await expect(page.getByTestId("jobs-empty").filter({ visible: true })).toHaveText("No jobs for today.");
});
