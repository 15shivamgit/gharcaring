import { expect, test } from "@playwright/test";
import { approvedPartner, queryDb } from "./helpers";

/*
 * P4-T06 (07-module-live-tracking §3/§7): while online, the partner app sends the last-known
 * location (the admin sees it in MySQL); when the server says they are offline, the switch flips;
 * and the stale-online cron sets a partner whose app went quiet for 20 minutes offline.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts
const CRON = "/api/cron/stale-online-mechanics";
const SPOT = { latitude: 25.4182, longitude: 86.1272, accuracy: 40 };

test.skip(({ isMobile }) => !isMobile, "the partner on a phone; run once");

const lastKnown = async (id: string) =>
  (await queryDb<{ lat: string; lng: string; accuracy_m: number }>("SELECT lat, lng, accuracy_m FROM mechanic_locations WHERE mechanic_id = ?", [id])).map(
    (r) => ({ lat: Number(r.lat), lng: Number(r.lng), accuracy: r.accuracy_m }),
  )[0];
const isOnlineInDb = async (id: string) => Number((await queryDb<{ v: number }>("SELECT is_online AS v FROM mechanics WHERE id = ?", [id]))[0]!.v);

test("an online partner's app sends the last-known location, and a quiet one is set offline", async ({ page, context, request }) => {
  test.slow();
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(SPOT);
  const id = await approvedPartner(page);
  await page.clock.install(); // time runs normally; fastForward below skips the minute between fixes

  // Online: the first fix goes at once.
  await page.goto("/en/partner");
  const toggle = page.getByRole("switch", { name: "Online" });
  await toggle.click(); // waits until hydrated
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => lastKnown(id), { timeout: 20_000 }).toEqual({ lat: 25.4182, lng: 86.1272, accuracy: 40 });
  await expect(page.getByTestId("location-off")).toHaveCount(0);

  // Set offline behind the app's back (the stale job, or staff): the next fix's answer flips the switch.
  await queryDb("UPDATE mechanics SET is_online = 0, online_since = NULL WHERE id = ?", [id]);
  await page.clock.fastForward("01:05");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("online-state")).toHaveText("You're offline");

  // Back online, then the app goes quiet (closed) for 20 minutes.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => isOnlineInDb(id)).toBe(1);
  await page.goto("about:blank");

  // The cron route needs the secret.
  expect((await request.get(CRON)).status()).toBe(401);
  expect((await request.get(CRON, { headers: { "x-cron-secret": "wrong" } })).status()).toBe(401);

  await queryDb("UPDATE mechanics SET online_since = online_since - INTERVAL 25 MINUTE WHERE id = ?", [id]);
  await queryDb("UPDATE mechanic_locations SET updated_at = updated_at - INTERVAL 25 MINUTE WHERE mechanic_id = ?", [id]);
  const run = await request.get(CRON, { headers: { "x-cron-secret": CRON_SECRET } });
  expect(run.status()).toBe(200);
  expect(run.headers()["cache-control"]).toContain("no-store");
  expect((await run.json()).setOffline).toBeGreaterThanOrEqual(1);
  expect(await isOnlineInDb(id)).toBe(0);
  expect(await lastKnown(id)).toBeDefined(); // kept for 24 h

  await page.goto("/en/partner");
  await expect(page.getByRole("switch", { name: "Online" })).toHaveAttribute("aria-checked", "false");
});

test("a partner who blocks location is told job requests need it", async ({ page }) => {
  const id = await approvedPartner(page, "Mohan Das");
  await page.goto("/en/partner");
  const toggle = page.getByRole("switch", { name: "Online" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("location-off")).toContainText("Location is off. Job requests need your location");
  expect(await lastKnown(id)).toBeUndefined();

  // Offline: no note.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("location-off")).toHaveCount(0);
});

test("the location route needs a partner session", async ({ request }) => {
  const res = await request.post("/api/partner/location", { data: { lat: 25.4, lng: 86.1 } });
  expect(res.status()).toBe(401);
  expect(res.headers()["cache-control"]).toContain("no-store");
});
