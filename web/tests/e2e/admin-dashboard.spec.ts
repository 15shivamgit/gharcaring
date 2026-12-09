import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { completeProfile, customerWithAddress, loginWithTestOtp, queryDb, randomTestNumber, seedBooking, unusedTestNumber } from "./helpers";

/*
 * P2-T09: only admins open /admin; the KPI tiles match MySQL; an admin created with
 * `pnpm db:seed --admin` logs in, gives consent once, and lands on the dashboard.
 *
 * AC-T03 (09 §4 "Dashboard v2") "done when": each role sees its widget set; the alerts list
 * refreshes by polling (≤ 15 s); the page meets the admin JS budget (350 KB of scripts, gzip).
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
  // super_admin's widget set (AC-T03); revenue is captured payments today, next to last week.
  await expect(page.getByTestId("kpi-revenue").locator("[data-value]")).toHaveText(/^₹/);
  await expect(page.getByTestId("kpi-total").getByTestId("tile-note")).toHaveText(/vs last|Same as last|^Last /);
  for (const id of ["attention", "partners-now", "today-breakdown", "weekly", "quick-actions"]) await expect(page.getByTestId(id)).toBeVisible();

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

/** A signed-up staff member (name + consent done) with this role and cities; returns their number. */
async function staffMember(role: string, cities: string[], name: string): Promise<string> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, name, `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, name]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, ?, ?)", [id, role, JSON.stringify(cities)]);
  return phone;
}

const WIDGETS = ["kpi-tiles", "kpi-revenue", "attention", "partners-now", "today-breakdown", "weekly", "field-onboardings", "finance", "content-card"];

async function expectWidgets(page: Page, shown: string[]) {
  for (const id of WIDGETS) await expect(page.getByTestId(id), id).toHaveCount(shown.includes(id) ? 1 : 0);
}

test("each staff role sees its own widget set", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.setTimeout(240_000);
  const sets: [role: string, shown: string[]][] = [
    ["ops_manager", ["kpi-tiles", "kpi-revenue", "attention", "partners-now", "today-breakdown", "weekly"]],
    ["ops_agent", ["kpi-tiles", "attention", "partners-now"]],
    ["finance", ["kpi-tiles", "kpi-revenue", "finance"]],
    ["field_agent", ["field-onboardings"]],
    ["content_editor", ["content-card"]],
  ];
  for (const [role, shown] of sets) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginWithTestOtp(page, await staffMember(role, ["Begusarai"], `Dash ${role}`));
    await expect(page).toHaveURL(/\/en\/admin$/);
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    await expectWidgets(page, shown);
    await context.close();
  }
});

test("Needs attention refreshes by itself; the city filter narrows to one of the staff member's cities", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  test.slow();
  const city = `DASH-${Math.random().toString(36).slice(2, 8)}`;
  const other = `${city}-B`;
  await loginWithTestOtp(page, await staffMember("ops_manager", [city, other], "Dash Desk"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.getByTestId("city-filter").getByLabel("City").selectOption(city);
  await page.getByTestId("city-filter").getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(new RegExp(`\\?city=${city}$`));
  await expect(page.getByTestId("city-showing")).toHaveText(` · Showing ${city}`);
  await expect(page.getByTestId("attention-otp-locked")).toHaveCount(0);

  // A technician at the door gets the start code wrong 5 times — no reload on our side.
  const { id } = await seedBooking(browser);
  await queryDb("UPDATE bookings SET status = 'arrived', dispatch_retry_at = NULL, address_snapshot = JSON_SET(address_snapshot, '$.city', ?) WHERE id = ?", [city, id]);
  await queryDb("UPDATE booking_otps SET attempts = 5 WHERE booking_id = ?", [id]);
  await expect(page.getByTestId("attention-otp-locked").locator(`[data-booking="${id}"]`)).toBeVisible({ timeout: 20_000 });

  // Another of their cities doesn't show it; a city outside their scope is ignored (their scope again).
  await page.goto(`/en/admin?city=${other}`);
  await expect(page.getByTestId("attention-otp-locked")).toHaveCount(0);
  await page.goto("/en/admin?city=Patna");
  await expect(page.getByTestId("city-showing")).toHaveCount(0);
  await expect(page.getByTestId("attention-otp-locked").locator(`[data-booking="${id}"]`)).toBeVisible();
});

test("the dashboard's first load stays inside the admin JS budget", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  const sizes = new Map<string, number>();
  page.on("response", async (response) => {
    if (response.request().resourceType() !== "script") return;
    const body = await response.body().catch(() => null);
    if (body) sizes.set(response.url(), gzipSync(body).length);
  });
  // A fresh load of the page, as a first visit would get it.
  await page.reload({ waitUntil: "networkidle" });
  const total = [...sizes.values()].reduce((s, n) => s + n, 0);
  testInfo.annotations.push({ type: "dashboard first-load JS (gzip)", description: `${Math.round(total / 1024)} KB in ${sizes.size} scripts` });
  expect(sizes.size).toBeGreaterThan(0);
  expect(total).toBeLessThanOrEqual(350 * 1024);
});

test("on a phone: tiles scroll sideways, quick actions, and the bottom bar's More opens the menu", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the phone layout");
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  const tiles = page.getByTestId("kpi-tiles");
  await expect(tiles).toBeVisible();
  expect(await tiles.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(page.getByTestId("quick-actions").getByRole("link", { name: "New booking" })).toBeVisible();

  const bar = page.getByTestId("admin-bottom-bar");
  await expect(bar.getByRole("link")).toHaveText(["Dashboard", "Bookings", "Dispatch"]);
  await bar.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("banner").getByTestId("admin-nav")).toBeVisible();
  await bar.getByRole("link", { name: "Bookings" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/bookings$/);
});
