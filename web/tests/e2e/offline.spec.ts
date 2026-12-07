import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, bookAc, customerWithAddress, queryDb } from "./helpers";

/*
 * P6-T08 (FR-A-07, 02 §8, ADR-031): in airplane mode the customer still sees the active booking
 * and its start code (the copy kept on the phone, on the offline page); booking actions wait for
 * the network; coming back online reloads the real page; the service worker keeps no private
 * page or API answer; signing out clears the phone's copy. Runs against the production build, so
 * the service worker is on.
 */

test.skip(({ isMobile }) => !isMobile, "a phone in airplane mode; run once");

/**
 * Typing an address while offline, as a fresh tab. Not page.goto on the open tab: Next's router
 * there may have a request waiting for the network, and when the page unloads it gives up and
 * loads that request's URL in full instead, which races the goto (CI run 47849216937).
 */
async function openInNewTab(open: Page, url: string) {
  const tab = await open.context().newPage();
  await open.close();
  await tab.goto(url);
  return tab;
}

const kept = (page: Page) => page.evaluate(() => localStorage.getItem("gc-saved-bookings"));

/** Runtime cache entries for APIs or signed-in pages (the precache holds only the offline page and static files). */
const privateCached = (page: Page) =>
  page.evaluate(async () => {
    const found: string[] = [];
    for (const name of await caches.keys()) {
      if (name.includes("precache")) continue;
      for (const request of await (await caches.open(name)).keys()) {
        const path = new URL(request.url).pathname;
        if (path.startsWith("/api/") || /^\/(en|hi)\/(app|partner|admin|login)(\/|$)/.test(path)) found.push(`${name} ${path}`);
      }
    }
    return found;
  });

test("airplane mode: the active booking and its start code; actions wait; nothing private cached; sign-out clears the copy", async ({ page, context, browser }) => {
  test.slow(); // two sign-ins and a booking
  const tech = await browser.newContext();
  const mechanicId = await approvedPartner(await tech.newPage(), "Raju Sharma");
  await tech.close();
  await customerWithAddress(page);
  const id = await bookAc(page);
  const [booking] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  const [start] = await queryDb<{ otp: string }>("SELECT otp FROM booking_otps WHERE booking_id = ?", [id]);
  await queryDb("UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, id]);

  // Online: the booking page shows the code and keeps the booking on the phone.
  await page.goto(`/en/app/bookings/${id}`);
  await expect(page.getByTestId("start-otp")).toHaveText(start!.otp);
  await expect.poll(() => kept(page)).toContain("Raju Sharma");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

  // The network drops on an open page: the banner says so and the booking's actions wait.
  await context.setOffline(true);
  await expect(page.getByTestId("offline-banner")).toContainText("You are offline");
  await expect(page.getByRole("button", { name: "Cancel booking" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Reschedule" })).toBeDisabled();

  // Opening the app in airplane mode: the offline page, with the active booking and its code.
  let app = await openInNewTab(page, "/en/app");
  await expect(app).toHaveURL(/\/en\/app$/);
  await expect(app.getByRole("heading", { name: "You are offline" })).toBeVisible();
  const card = app.getByTestId("offline-booking");
  await expect(card).toContainText(`Booking ID: ${booking!.code}`);
  await expect(card).toContainText("Assigned");
  await expect(card).toContainText("Ward 12, Near Durga Mandir, Vishnupur");
  await expect(card.getByRole("link", { name: "Call Raju Sharma" })).toHaveAttribute("href", /^tel:\+91\d{10}$/);
  await expect(card.getByTestId("start-otp")).toHaveText(start!.otp);
  await expect(app.getByText(/^Saved on this phone .+\. It may have changed since\.$/)).toBeVisible();

  // The same in Hindi.
  app = await openInNewTab(app, "/hi/app/bookings");
  await expect(app.getByRole("heading", { name: "आप ऑफ़लाइन हैं" })).toBeVisible();
  await expect(app.getByTestId("offline-booking")).toContainText(`बुकिंग ID: ${booking!.code}`);

  // Back online: the page asked for loads by itself; the service worker kept nothing private.
  await context.setOffline(false);
  await expect(app.getByRole("heading", { name: "My bookings" }).or(app.getByRole("heading", { name: "मेरी बुकिंग" }))).toBeVisible();
  expect(await privateCached(app)).toEqual([]);

  // Signing out clears the phone's copy.
  await app.goto("/en/app/profile");
  await app.getByRole("button", { name: "Sign out" }).click();
  await expect(app).not.toHaveURL(/\/app/);
  expect(await kept(app)).toBeNull();
});
