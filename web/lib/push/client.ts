/*
 * Push notifications in the browser (P6-T02, 05-external-services §5): can this browser get
 * them, and the small helpers the subscribe flow (lib/hooks/use-push.ts) needs.
 */

export type PushEnv = {
  userAgent: string;
  /** Opened from the Home Screen / as an installed app. */
  standalone: boolean;
  maxTouchPoints: number;
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  permission: NotificationPermission | null;
};

/**
 * `ios-install`: iPhone/iPad push works only in the app added to the Home Screen (iOS 16.4+).
 * `in-app`: an Android app's built-in browser (WebView) can't subscribe — open Chrome.
 */
export type PushAvailability = "in-app" | "ios-install" | "unsupported" | "denied" | "ready";

const ANDROID_IN_APP = /; wv\)|FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|MicroMessenger/i;

export function pushAvailability(env: PushEnv): PushAvailability {
  const ua = env.userAgent;
  // iPadOS reports a Mac; touch points give it away.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && env.maxTouchPoints > 1);
  if (ios && !env.standalone) return "ios-install";
  if (!ios && /Android/i.test(ua) && ANDROID_IN_APP.test(ua)) return "in-app";
  if (!env.serviceWorker || !env.pushManager || !env.notification) return "unsupported";
  if (env.permission === "denied") return "denied";
  return "ready";
}

export function readPushEnv(): PushEnv {
  const notification = "Notification" in window;
  return {
    userAgent: navigator.userAgent,
    standalone: window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    serviceWorker: "serviceWorker" in navigator,
    pushManager: "PushManager" in window,
    notification,
    permission: notification ? Notification.permission : null,
  };
}

/** Android: opens `href` in Chrome from another app's browser (falls back to the page itself). */
export function chromeIntentUrl(href: string): string {
  const url = new URL(href);
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.slice(0, -1)};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

/** The VAPID public key (base64url) as `applicationServerKey` bytes. */
export function applicationServerKey(publicKey: string): Uint8Array<ArrayBuffer> {
  const b64 = publicKey.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (publicKey.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Whether a subscription was made for this key (a new key pair needs a new subscription). */
export function madeForKey(subscription: PushSubscription, publicKey: string): boolean {
  const key = subscription.options?.applicationServerKey;
  if (!key) return true; // the browser doesn't say: assume so
  const a = new Uint8Array(key);
  const b = applicationServerKey(publicKey);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Fired on window when this page turns notifications on or off (the sign-out button re-reads the endpoint). */
export const PUSH_CHANGE_EVENT = "gc-push-change";

export function announcePushChange() {
  window.dispatchEvent(new Event(PUSH_CHANGE_EVENT));
}

/** This browser's push endpoint, if it has a subscription. */
export async function currentPushEndpoint(): Promise<string | null> {
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  return sub?.endpoint ?? null;
}

const OWNER_KEY = "gc-push-user";

/**
 * Who turned notifications on in this browser. A phone shared by two accounts: the second one
 * sees "off" until they turn it on themselves (their own consent), which moves the subscription.
 */
export const pushOwner = {
  get(): string | null {
    try {
      return localStorage.getItem(OWNER_KEY);
    } catch {
      return null;
    }
  },
  set(userId: string) {
    try {
      localStorage.setItem(OWNER_KEY, userId);
    } catch {
      // storage blocked: the switch shows "off" next time; nothing breaks
    }
  },
  clear() {
    try {
      localStorage.removeItem(OWNER_KEY);
    } catch {
      // as above
    }
  },
};

/**
 * The service worker's registration once active. On a first visit it may not be registered yet,
 * so wait for it; null if none is active within `ms` (development: no worker at all).
 */
export async function pushRegistration(ms = 5000): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing?.active) return existing;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
