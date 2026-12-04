import { expect, test, type Page } from "@playwright/test";
import { bookAc, customerWithAddress, queryDb } from "./helpers";

/*
 * P2-T15: one booking run leaves the funnel in analytics_events —
 * service_viewed → booking_step_viewed 1, 2, 3 → booking_confirmed — each with
 * { service, locale, source } (+ step, city). Leaving the wizard early is booking_abandoned.
 */

const FUNNEL = ["service_viewed", "booking_step_viewed", "booking_confirmed", "booking_abandoned"];

type Row = { event: string; props: Record<string, unknown>; user_id: string | null };

async function funnelEvents(anonId: string): Promise<Row[]> {
  const rows = await queryDb<{ event: string; props: string | Record<string, unknown>; user_id: string | null }>(
    `SELECT event, props, user_id FROM analytics_events WHERE anon_id = ? AND event IN (${FUNNEL.map(() => "?").join(",")}) ORDER BY id`,
    [anonId, ...FUNNEL],
  );
  return rows.map((r) => ({ ...r, props: typeof r.props === "string" ? JSON.parse(r.props) : r.props }));
}

const summary = (rows: Row[]) => rows.map((r) => (r.event === "booking_step_viewed" ? `step ${r.props.step}` : r.event));

async function anonIdOf(page: Page) {
  const id = await page.evaluate(() => localStorage.getItem("gc-anon-id"));
  expect(id).toBeTruthy();
  return id!;
}

test("a booking run records the funnel; leaving the wizard records abandoned", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one funnel run is enough");
  test.slow();

  // Arrives from a WhatsApp link: the first page fixes the session's source.
  await page.goto("/en?utm_source=whatsapp");
  // The source is saved once the page has hydrated (first page_view); on a slow CI runner that can
  // be after the load event, so wait for it before moving on.
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("gc-src")), { timeout: 15_000 }).toBe("whatsapp");
  await customerWithAddress(page);
  const anonId = await anonIdOf(page);

  await page.goto("/en/services/ac-repair");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await bookAc(page);

  const common = { service: "ac-repair", locale: "en", source: "whatsapp" };
  await expect(async () => {
    const rows = await funnelEvents(anonId);
    expect(summary(rows)).toEqual(["service_viewed", "step 1", "step 2", "step 3", "booking_confirmed"]);
  }).toPass({ timeout: 15_000 });
  const rows = await funnelEvents(anonId);
  expect(rows[0]!.props).toEqual(common);
  expect(rows[1]!.props).toEqual({ ...common, step: 1 });
  expect(rows[3]!.props).toEqual({ ...common, step: 3, city: "Begusarai" });
  expect(rows[4]!.props).toMatchObject({ ...common, step: 3, city: "Begusarai", photos: 0 });
  expect(rows[4]!.user_id).toBeTruthy(); // logged in by then
  // Moving between steps and confirming never counts as abandoning.
  expect(rows.some((r) => r.event === "booking_abandoned")).toBe(false);

  // Start again, go to step 2, back to step 1 (still inside), then leave with the wizard's back link.
  await page.goto("/en/app/book/ac-repair");
  await page.getByRole("button", { name: "Not cooling", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/address$/);
  await page.getByRole("link", { name: "Back" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/app\/book\/ac-repair$/);
  await page.getByRole("link", { name: "Back" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(async () => {
    const after = (await funnelEvents(anonId)).slice(5);
    expect(summary(after)).toEqual(["step 1", "step 2", "step 1", "booking_abandoned"]);
    expect(after[3]!.props).toEqual({ ...common, step: 1, outcome: "left" });
  }).toPass({ timeout: 15_000 });
  // Closing the tab mid-way (`closed`, sent from pagehide) is best effort: headless Chromium does not
  // reliably deliver unload beacons, so components/booking/step-viewed.test.tsx covers it instead.
});
