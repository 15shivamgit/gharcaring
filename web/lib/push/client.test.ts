import { afterEach, describe, expect, it, vi } from "vitest";
import {
  announcePushChange,
  applicationServerKey,
  chromeIntentUrl,
  currentPushEndpoint,
  madeForKey,
  pushAvailability,
  pushOwner,
  pushRegistration,
  readPushEnv,
  type PushEnv,
} from "./client";

// P6-T02: can this browser get push, and the helpers of the subscribe flow.

const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_WEBVIEW = "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_FB = `${ANDROID} [FBAN/EMA;FBLC/en_US;FBAV/400.0.0.0]`;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

const env = (over: Partial<PushEnv> = {}): PushEnv => ({
  userAgent: ANDROID,
  standalone: false,
  maxTouchPoints: 5,
  serviceWorker: true,
  pushManager: true,
  notification: true,
  permission: "default",
  ...over,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "serviceWorker");
  localStorage.clear();
});

describe("pushAvailability", () => {
  it.each<[string, Partial<PushEnv>, string]>([
    ["Android Chrome", {}, "ready"],
    ["Android Chrome, already allowed", { permission: "granted" }, "ready"],
    ["Android, blocked", { permission: "denied" }, "denied"],
    ["an Android app's WebView", { userAgent: ANDROID_WEBVIEW }, "in-app"],
    ["Facebook's browser on Android", { userAgent: ANDROID_FB }, "in-app"],
    ["iPhone Safari tab", { userAgent: IPHONE, pushManager: false, notification: false }, "ios-install"],
    ["iPhone Home Screen app", { userAgent: IPHONE, standalone: true }, "ready"],
    ["iPhone Home Screen app on iOS < 16.4", { userAgent: IPHONE, standalone: true, pushManager: false }, "unsupported"],
    ["iPad (reports a Mac)", { userAgent: IPAD, maxTouchPoints: 5 }, "ios-install"],
    ["a real Mac", { userAgent: IPAD, maxTouchPoints: 0 }, "ready"],
    ["no service worker", { serviceWorker: false }, "unsupported"],
    ["no Notification", { notification: false }, "unsupported"],
  ])("%s → %s", (_name, over, expected) => {
    expect(pushAvailability(env(over))).toBe(expected);
  });
});

describe("readPushEnv", () => {
  it("reads the browser", () => {
    window.matchMedia = vi.fn(() => ({ matches: true }) as MediaQueryList);
    vi.stubGlobal("Notification", { permission: "granted" });
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} });
    expect(readPushEnv()).toMatchObject({ standalone: true, serviceWorker: true, pushManager: true, notification: true, permission: "granted" });
  });

  it("iOS standalone flag; no Notification at all", () => {
    window.matchMedia = vi.fn(() => ({ matches: false }) as MediaQueryList);
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    const saved = Reflect.get(window, "Notification");
    Reflect.deleteProperty(window, "Notification");
    try {
      expect(readPushEnv()).toMatchObject({ standalone: true, notification: false, permission: null, serviceWorker: false });
    } finally {
      Reflect.deleteProperty(navigator, "standalone");
      if (saved) Reflect.set(window, "Notification", saved);
    }
  });
});

describe("helpers", () => {
  it("chromeIntentUrl opens the same page in Chrome", () => {
    expect(chromeIntentUrl("https://gharcare.example/en/app?x=1")).toBe(
      "intent://gharcare.example/en/app?x=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fgharcare.example%2Fen%2Fapp%3Fx%3D1;end",
    );
  });

  it("applicationServerKey decodes base64url (any padding)", () => {
    expect([...applicationServerKey("-_8")]).toEqual([0xfb, 0xff]);
    expect([...applicationServerKey("AQID")]).toEqual([1, 2, 3]);
  });

  it("madeForKey compares the subscription's key with ours", () => {
    const sub = (key: ArrayBuffer | null) => ({ options: { applicationServerKey: key } }) as unknown as PushSubscription;
    expect(madeForKey(sub(applicationServerKey("AQID").buffer), "AQID")).toBe(true);
    expect(madeForKey(sub(applicationServerKey("AQIE").buffer), "AQID")).toBe(false);
    expect(madeForKey(sub(applicationServerKey("AQIDBA").buffer), "AQID")).toBe(false);
    expect(madeForKey(sub(null), "AQID")).toBe(true);
  });

  it("pushOwner remembers who turned it on; blocked storage doesn't throw", () => {
    pushOwner.set("u1");
    expect(pushOwner.get()).toBe("u1");
    pushOwner.clear();
    expect(pushOwner.get()).toBeNull();
    const boom = () => {
      throw new Error("blocked");
    };
    const spies = [vi.spyOn(Storage.prototype, "getItem").mockImplementation(boom), vi.spyOn(Storage.prototype, "setItem").mockImplementation(boom), vi.spyOn(Storage.prototype, "removeItem").mockImplementation(boom)];
    expect(pushOwner.get()).toBeNull();
    expect(() => pushOwner.set("u1")).not.toThrow();
    expect(() => pushOwner.clear()).not.toThrow();
    spies.forEach((s) => s.mockRestore());
  });
});

describe("pushRegistration", () => {
  const sw = (value: unknown) => Object.defineProperty(navigator, "serviceWorker", { configurable: true, value });

  it("no service worker support: null", async () => {
    expect(await pushRegistration()).toBeNull();
  });

  it("first visit, not registered yet: waits for it to be ready; none at all (development): null after the wait", async () => {
    const reg = { active: {} };
    sw({ getRegistration: async () => undefined, ready: Promise.resolve(reg) });
    expect(await pushRegistration()).toBe(reg);

    vi.useFakeTimers();
    sw({ getRegistration: async () => undefined, ready: new Promise(() => undefined) });
    const waiting = pushRegistration();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await waiting).toBeNull();
  });

  it("an active worker: at once", async () => {
    const reg = { active: {} };
    sw({ getRegistration: async () => reg });
    expect(await pushRegistration()).toBe(reg);
  });

  it("still installing: waits for it, or gives up after the timeout", async () => {
    const reg = { active: null };
    sw({ getRegistration: async () => reg, ready: Promise.resolve(reg) });
    expect(await pushRegistration()).toBe(reg);

    vi.useFakeTimers();
    sw({ getRegistration: async () => reg, ready: new Promise(() => undefined) });
    const waiting = pushRegistration(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await waiting).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("push change and the current endpoint", () => {
  it("announcePushChange fires the event", () => {
    const seen = vi.fn();
    window.addEventListener("gc-push-change", seen);
    announcePushChange();
    window.removeEventListener("gc-push-change", seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("currentPushEndpoint: the subscription's endpoint, or null", async () => {
    expect(await currentPushEndpoint()).toBeNull(); // no service worker
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/x" };
    let current: typeof sub | null = sub;
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => current } }) },
    });
    expect(await currentPushEndpoint()).toBe(sub.endpoint);
    current = null;
    expect(await currentPushEndpoint()).toBeNull();
  });
});
