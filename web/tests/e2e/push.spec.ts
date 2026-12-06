import { expect, test, type Page } from "@playwright/test";
import { approvedPartner, bookAc, customerWithAddress, queryDb } from "./helpers";

/*
 * P6-T02: turning notifications on and off saves and removes this phone's push subscription,
 * for the right app. Headless Chromium can't reach a real push service, so PushManager is stubbed
 * (a fake FCM endpoint kept in localStorage). The permission is stubbed as granted too: CI's
 * bundled headless Chromium answers "denied" even after grantPermissions (the installed Chrome
 * used locally doesn't). The service worker and the server side are real. Real phones:
 * docs/guides/06-testing.md §5.
 */

test.skip(({ isMobile }) => !isMobile, "the customer and partner apps on phones");

async function stubPush(page: Page) {
  await page.addInitScript(() => {
    // As if the person tapped Allow.
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
    Notification.requestPermission = async () => "granted";
    const KEY = "e2e-push-endpoint";
    const make = (endpoint: string) => ({
      endpoint,
      expirationTime: null,
      options: { applicationServerKey: null, userVisibleOnly: true },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: `B${"A".repeat(86)}`, auth: "abcdefghijklmnopqrstu_" } }),
      unsubscribe: async () => {
        localStorage.removeItem(KEY);
        return true;
      },
    });
    PushManager.prototype.getSubscription = async function () {
      const endpoint = localStorage.getItem(KEY);
      return (endpoint ? make(endpoint) : null) as unknown as PushSubscription;
    };
    PushManager.prototype.subscribe = async function () {
      const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${crypto.randomUUID()}`;
      localStorage.setItem(KEY, endpoint);
      return make(endpoint) as unknown as PushSubscription;
    };
  });
}

const subscriptionsOf = (phone: string) =>
  queryDb<{ app: string; ua: string | null }>(
    "SELECT s.app, s.user_agent AS ua FROM push_subscriptions s JOIN profiles p ON p.id = s.user_id WHERE p.phone = ?",
    [`+91${phone}`],
  );

test("customer: the card after booking turns it on; the profile switch turns it off; signing out removes it", async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["notifications"]);
  await stubPush(page);
  const phone = await customerWithAddress(page);
  await bookAc(page); // lands on the booking detail

  const card = page.getByTestId("push-card").filter({ visible: true });
  await expect(card).toHaveAttribute("data-state", "off");
  await expect(card).toContainText("Get booking updates");
  await card.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => subscriptionsOf(phone)).toEqual([{ app: "customer", ua: expect.stringContaining("Android") }]);

  await page.goto("/en/app/profile");
  const toggle = page.getByTestId("push-switch").filter({ visible: true });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("push-test").filter({ visible: true })).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect.poll(async () => (await subscriptionsOf(phone)).length).toBe(0);

  // On again, then sign out: the phone stops getting this user's notifications.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await subscriptionsOf(phone)).length).toBe(1);
  await expect(page.locator('input[name="pushEndpoint"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Sign out" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect.poll(async () => (await subscriptionsOf(phone)).length).toBe(0);
});

test("partner: the card on home turns it on for the partner app; the profile shows it, in Hindi too", async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["notifications"]);
  await stubPush(page);
  const mechanicId = await approvedPartner(page);
  const [me] = await queryDb<{ phone: string }>("SELECT phone FROM profiles WHERE id = ?", [mechanicId]);
  const phone = me!.phone.slice(3);

  await page.goto("/en/partner");
  const card = page.getByTestId("push-card").filter({ visible: true });
  await expect(card).toContainText("Don't miss new jobs");
  await card.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => subscriptionsOf(phone)).toEqual([{ app: "partner", ua: expect.stringContaining("Android") }]);

  await page.goto("/hi/partner/profile");
  const toggle = page.getByTestId("push-switch").filter({ visible: true });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(toggle).toContainText("इस फ़ोन पर नोटिफ़िकेशन");
});
