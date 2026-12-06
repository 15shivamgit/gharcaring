import { noticeFromPush, sameOriginUrl } from "./message";

/*
 * The service worker's push handlers (P6-T02), kept out of app/sw.ts so they can be tested.
 * `push`: show the notification. `notificationclick`: focus the app on the notification's page,
 * or open it.
 */

type WindowClientLike = { url: string; focus(): Promise<unknown>; navigate(url: string): Promise<unknown> };

export type SwScope = {
  location: { origin: string };
  registration: { showNotification(title: string, options: NotificationOptions): Promise<void> };
  clients: {
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<readonly WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
};

type PushEventLike = { data: { json(): unknown } | null; waitUntil(promise: Promise<unknown>): void; notification?: unknown };
type ClickEventLike = { notification: { close(): void; data?: unknown }; waitUntil(promise: Promise<unknown>): void };

export function handlePush(scope: SwScope, event: PushEventLike): void {
  // A browser with Declarative Web Push already has the notification to show (`event.notification`):
  // it shows it unless we replace it, so leave it alone.
  if (event.notification) return;
  let data: unknown = null;
  try {
    data = event.data?.json() ?? null;
  } catch {
    data = null; // not JSON: the plain fallback
  }
  const { title, options } = noticeFromPush(data, scope.location.origin);
  event.waitUntil(scope.registration.showNotification(title, options));
}

export function handleNotificationClick(scope: SwScope, event: ClickEventLike): void {
  event.notification.close();
  const url = sameOriginUrl((event.notification.data as { url?: unknown } | null | undefined)?.url, scope.location.origin);
  event.waitUntil(openPage(scope, url));
}

async function openPage(scope: SwScope, url: string): Promise<void> {
  const windows = await scope.clients.matchAll({ type: "window", includeUncontrolled: true });
  const same = windows.find((w) => w.url === url);
  if (same) {
    await same.focus();
    return;
  }
  const open = windows[0];
  if (open) {
    try {
      await open.focus();
      // null when the browser won't move that window (not controlled by this worker).
      if (await open.navigate(url)) return;
    } catch {
      // fall through to a new window
    }
  }
  await scope.clients.openWindow(url);
}
