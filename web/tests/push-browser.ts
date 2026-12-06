import { vi } from "vitest";
import { applicationServerKey } from "@/lib/push/client";

/*
 * A fake browser for push tests (P6-T02): a service worker registration whose pushManager
 * remembers one subscription, Notification with a chosen answer, and the user agent.
 */

export const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
export const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
export const KEY = `B${"A".repeat(86)}`;
export const OLD_KEY = `B${"Q".repeat(86)}`;

export type FakeSubscription = ReturnType<typeof fakeSubscription>;

export function fakeSubscription(endpoint: string, key = KEY) {
  return {
    endpoint,
    options: { applicationServerKey: applicationServerKey(key).buffer },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: vi.fn(async () => true),
  };
}

export function fakeBrowser({
  userAgent = ANDROID_UA,
  standalone = false,
  permission = "default" as NotificationPermission,
  answer = "granted" as NotificationPermission,
  subscription = null as FakeSubscription | null,
  registered = true,
} = {}) {
  const state = { subscription, created: 0 };
  const pushManager = {
    getSubscription: vi.fn(async () => state.subscription),
    subscribe: vi.fn(async () => {
      state.created += 1;
      state.subscription = fakeSubscription(`https://fcm.googleapis.com/fcm/send/new-${state.created}`);
      return state.subscription;
    }),
  };
  const registration = { active: {}, pushManager };
  const requestPermission = vi.fn(async () => answer);
  const getRegistration = vi.fn(async (): Promise<typeof registration | undefined> => (registered ? registration : undefined));
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: userAgent });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration, ready: registered ? Promise.resolve(registration) : new Promise(() => undefined) },
  });
  window.matchMedia = vi.fn(() => ({ matches: standalone }) as MediaQueryList);
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission, requestPermission });
  return { state, pushManager, requestPermission, registration, getRegistration };
}

export function resetFakeBrowser() {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(navigator, "userAgent");
  localStorage.clear();
  sessionStorage.clear();
}
