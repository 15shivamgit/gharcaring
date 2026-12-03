import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { completeProfile, customerWithAddress, loginWithTestOtp, queryDb, randomTestNumber, seedBooking } from "./helpers";

/*
 * P2-T09: only admins open /admin; the KPI tiles match MySQL; an admin created with
 * `pnpm db:seed --admin` logs in, gives consent once, and lands on the dashboard.
 */

const DEMO_ADMIN = "9999900001"; // db/seed/demo.ts (CI and local dev run `pnpm db:seed --demo`)

/** India-time calendar day, the same rule as todayIST(). */
const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

async function dbKpis() {
  const rows = await queryDb<{ status: string; n: number }>(
    "SELECT status, COUNT(*) AS n FROM bookings WHERE scheduled_date = ? GROUP BY status",
    [todayIST()],
  );
  const n = (...s: string[]) => rows.filter((r) => s.includes(r.status)).reduce((sum, r) => sum + Number(r.n), 0);
  return {
    total: rows.reduce((sum, r) => sum + Number(r.n), 0),
    pending: n("pending"),
    inProgress: n("assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"),
    completed: n("completed"),
    cancelled: n("cancelled"),
  };
}

test("customers can't open /admin", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.slow();
  await customerWithAddress(page);
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toHaveCount(0);
});

test("logged-out visitors are sent to login", async ({ page }) => {
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/login/);
});

test("admin dashboard: KPI tiles match the database", async ({ page, browser }) => {
  test.slow();
  await seedBooking(browser); // "Recent activity" needs at least one event, whatever ran before
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByTestId("kpi-revenue")).toContainText("Arrives with payments");

  // Other workers may be booking at the same moment, so compare until one read lines up.
  await expect(async () => {
    await page.reload();
    const tile = async (id: string) => Number(await page.getByTestId(id).locator("[data-value]").textContent());
    const shown = {
      total: await tile("kpi-total"),
      pending: await tile("kpi-pending"),
      inProgress: await tile("kpi-in-progress"),
      completed: await tile("kpi-completed"),
      cancelled: await tile("kpi-cancelled"),
    };
    expect(shown).toEqual(await dbKpis());
  }).toPass({ timeout: 30_000 });

  await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
  await expect(page.getByTestId("recent-activity").locator("li").first()).toContainText(/GC\d{4}-\d{5}/);
});

test("an admin made with `db:seed --admin` gives consent once, then lands on the dashboard", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.slow();
  const phone = randomTestNumber();
  // Same script as `pnpm db:seed`, run through node + tsx directly (no shell, so "Ops Lead" stays one argument).
  const out = execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "db/seed.ts", "--admin", phone, "--name", "Ops Lead"], {
    encoding: "utf8",
  });
  expect(out).toContain("Admin created");

  await loginWithTestOtp(page, phone);
  // Name + consent are the person's own step (the seed leaves consent empty).
  await expect(page.getByLabel("Full name")).toHaveValue("Ops Lead");
  await completeProfile(page, "Ops Lead");
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
