import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, queryDb, seedBooking } from "./helpers";

/*
 * P5-T03 (07-module-live-tracking §3, §5): while on the way, the partner job detail shares the
 * phone's position — the live location row follows the (emulated) GPS, the screen is kept awake,
 * and sharing stops once the start code is accepted. Leaving the job screen pauses it; coming
 * back starts again. The job is assigned in MySQL, as in partner-job.spec.ts.
 *
 * The browser's Wake Lock is replaced by a stub that counts held locks (headless Chrome may refuse
 * a real one). A real phone on the road is the owner's check (docs/tasks/phase-5.md).
 */

const START = { latitude: 25.4002, longitude: 86.1272 }; // ~2 km south of the pin
const MID = { latitude: 25.4092, longitude: 86.1272 }; // ~1 km on
const PIN = { latitude: 25.4182, longitude: 86.1272 };
const IST_NOW = "CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')";
/** A date whose 9 AM slot is already open for Start journey (from 7 AM IST), whatever the hour. */
const OPEN_DAY = `DATE(${IST_NOW} - INTERVAL 7 HOUR)`;

test.skip(({ isMobile }) => !isMobile, "the partner app is used on a phone");

async function assignedJob(page: Page, browser: Parameters<typeof seedBooking>[0], status = "assigned") {
  const mechanicId = await approvedPartner(page);
  const { id } = await seedBooking(browser);
  await queryDb(
    `UPDATE bookings SET mechanic_id = ?, status = ?, assigned_at = UTC_TIMESTAMP(3), journey_started_at = IF(? = 'on_the_way', UTC_TIMESTAMP(3), NULL),
       scheduled_date = ${OPEN_DAY}, time_slot = '09_12', lat = ?, lng = ? WHERE id = ?`,
    [mechanicId, status, status, PIN.latitude, PIN.longitude, id],
  );
  return id;
}

/** Counts screen wake locks held by the page (window.__wake.held). */
async function stubWakeLock(page: Page) {
  await page.addInitScript(() => {
    const wake = { requested: 0, held: 0 };
    Object.assign(window, { __wake: wake });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          wake.requested += 1;
          wake.held += 1;
          let released = false;
          return {
            get released() {
              return released;
            },
            release: async () => {
              if (released) return;
              released = true;
              wake.held -= 1;
            },
            addEventListener() {},
            removeEventListener() {},
          };
        },
      },
    });
  });
}
const wakeHeld = (page: Page) => page.evaluate(() => (window as unknown as { __wake: { held: number } }).__wake.held);

/** Times (ms) of the page's position posts for this booking. */
function countPosts(page: Page, id: string): number[] {
  const posts: number[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith(`/api/bookings/${id}/location`)) posts.push(Date.now());
  });
  return posts;
}

async function livePoint(id: string) {
  const [row] = await queryDb<{ lat: string; lng: string }>("SELECT lat, lng FROM booking_live_location WHERE booking_id = ?", [id]);
  return row ? { lat: Number(row.lat), lng: Number(row.lng) } : null;
}

const status = (page: Page) => page.getByTestId("job-status");
const action = (page: Page) => page.getByTestId("job-action");
const tracker = (page: Page) => page.getByTestId("journey-tracker").filter({ visible: true });
const sharing = (page: Page) => page.getByTestId("journey-sharing").filter({ visible: true });

test("on the way the position follows the phone with the screen kept on; the start code ends it", async ({ page, context, browser }) => {
  test.setTimeout(150_000); // two logins, a 10 s move, and a 12 s quiet check
  const id = await assignedJob(page, browser);
  const otp = (await queryDb<{ otp: string }>("SELECT otp FROM booking_otps WHERE booking_id = ?", [id]))[0]!.otp;
  await stubWakeLock(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(START);
  const posts = countPosts(page, id);

  // Not shared before the journey.
  await page.goto(`/en/partner/jobs/${id}`);
  await expect(action(page)).toHaveText("Start journey");
  await expect(page.getByTestId("journey-tracker")).toHaveCount(0);

  // Start journey: the first position goes at once; the screen stays on.
  await action(page).click();
  await expect(status(page)).toHaveText("On the way");
  await expect(sharing(page)).toHaveText("Sharing your live location with the customer");
  await expect(tracker(page)).toContainText("Keep this screen open while travelling.");
  await expect.poll(() => livePoint(id)).toEqual({ lat: START.latitude, lng: START.longitude });
  await expect.poll(() => wakeHeld(page)).toBe(1);

  // Moving: the new position reaches the server within about 10 s.
  await context.setGeolocation(MID);
  await expect.poll(() => livePoint(id), { timeout: 20_000 }).toEqual({ lat: MID.latitude, lng: MID.longitude });

  // Arrived: still shared until the start code.
  await context.setGeolocation(PIN);
  await action(page).click();
  await expect(status(page)).toHaveText("Arrived");
  await expect(sharing(page)).toBeVisible();

  // The start code: no more sharing, the point is deleted, the screen may sleep.
  await action(page).click();
  await page.getByTestId("start-code-digit").first().fill(otp);
  await page.getByRole("button", { name: "Start job" }).click();
  await expect(status(page)).toHaveText("Inspecting");
  await expect(page.getByTestId("journey-tracker")).toHaveCount(0);
  expect(await livePoint(id)).toBeNull();
  await expect.poll(() => wakeHeld(page)).toBe(0);
  const sent = posts.length;
  await context.setGeolocation(START); // a move would be sent after 10 s if anything still listened
  await page.waitForTimeout(12_000);
  expect(posts.length).toBe(sent);
  expect(await livePoint(id)).toBeNull();
});

test("offline is said; leaving the job screen pauses sharing and coming back resumes it", async ({ page, context, browser }) => {
  test.setTimeout(150_000);
  const id = await assignedJob(page, browser, "on_the_way");
  await stubWakeLock(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(START);
  const posts = countPosts(page, id);

  await page.goto(`/en/partner/jobs/${id}`);
  await expect(sharing(page)).toHaveAttribute("data-phase", "sharing");
  await expect.poll(() => livePoint(id)).toEqual({ lat: START.latitude, lng: START.longitude });

  // No internet: the card says so, and stops saying so when it is back.
  await context.setOffline(true);
  await expect(sharing(page)).toContainText("No internet. The customer sees your last position");
  await context.setOffline(false);
  await expect(sharing(page)).not.toHaveAttribute("data-phase", "offline");

  // Off to the jobs list (the job page stays mounted, hidden): nothing is sent, the screen may sleep.
  await page.getByRole("navigation", { name: "App navigation" }).getByRole("link", { name: "Jobs" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/jobs$/);
  await expect.poll(() => wakeHeld(page)).toBe(0);
  const sent = posts.length;
  await context.setGeolocation(MID);
  await page.waitForTimeout(12_000);
  expect(posts.length).toBe(sent);
  expect(await livePoint(id)).toEqual({ lat: START.latitude, lng: START.longitude });

  // Back to the job: sharing starts again with the current position, at once.
  await page.getByTestId("job-card").filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/en/partner/jobs/${id}$`));
  await expect(sharing(page)).toHaveAttribute("data-phase", "sharing");
  await expect.poll(() => livePoint(id)).toEqual({ lat: MID.latitude, lng: MID.longitude });
  await expect.poll(() => wakeHeld(page)).toBe(1);
});
