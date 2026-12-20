import { expect, test } from "@playwright/test";
import mysql from "mysql2/promise";

/*
 * P0-T12: /api/events accepts allow-listed events (they land in analytics_events) and refuses
 * unknown names or personal-data props. Page views are sent by the browser on navigation.
 */

test.describe.configure({ mode: "serial" });

async function eventsFor(anonId: string) {
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");
  const db = await mysql.createConnection(process.env.DATABASE_URL!);
  try {
    const [rows] = await db.query("SELECT event, props FROM analytics_events WHERE anon_id = ? ORDER BY id", [anonId]);
    return rows as { event: string; props: Record<string, unknown> }[];
  } finally {
    await db.end();
  }
}

test("valid events are stored; bad names and personal data are rejected", async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "server-side check; run once");
  test.setTimeout(120_000);
  const anonId = `e2e${Date.now()}x${Math.floor(Math.random() * 1e6)}`;

  // Every browser in the run shares 127.0.0.1, so a busy minute (the a11y sweep) can use up the
  // 300-per-IP limit: wait it out. A refused (429) event is not stored, so one row still lands.
  await expect
    .poll(async () => (await request.post("/api/events", { data: { event: "booking_step_viewed", anonId, props: { step: 1, service: "ac-repair" } } })).status(), {
      timeout: 75_000,
      intervals: [2_000, 5_000, 10_000],
    })
    .toBe(204);
  expect((await request.post("/api/events", { data: { event: "credit_card", anonId } })).status()).toBe(400);
  expect((await request.post("/api/events", { data: { event: "page_view", anonId, props: { phone: "9876543210" } } })).status()).toBe(400);
  expect((await request.post("/api/events", { data: { event: "page_view", anonId, props: { path: "/en/login?phone=9876543210" } } })).status()).toBe(400);
  expect((await request.post("/api/events", { data: "not json", headers: { "content-type": "text/plain" } })).status()).toBe(400);

  await expect.poll(() => eventsFor(anonId)).toEqual([{ event: "booking_step_viewed", props: { step: 1, service: "ac-repair" } }]);
});

test("the browser sends a page_view with the path", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "run once");
  await page.goto("/en");
  // The tracker runs after hydration, which can land after `load` on a slow runner.
  const readAnonId = () => page.evaluate(() => localStorage.getItem("gc-anon-id"));
  await expect.poll(readAnonId).toMatch(/^[0-9a-f]{32}$/);
  const anonId = await readAnonId();
  await page.locator("#services").getByRole("link", { name: /AC Repair/ }).click();
  await expect(page).toHaveURL(/\/en\/services\/ac-repair$/);
  await expect
    .poll(async () => (await eventsFor(anonId!)).filter((e) => e.event === "page_view").map((e) => e.props.path))
    .toEqual(["/en", "/en/services/ac-repair"]);
});
