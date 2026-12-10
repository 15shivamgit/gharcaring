/// <reference lib="webworker" />
import { defaultCache } from "@serwist/turbopack/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";
import { handleNotificationClick, handlePush } from "../lib/push/sw-handlers";
import { dropPrivateEntries, isPrivatePath } from "../lib/offline/sw-cache";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const isDocument = (request: Request) => request.destination === "document";
const isHindi = (request: Request) => new URL(request.url).pathname.startsWith("/hi");

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // One person's pages and API answers are never cached (ADR-031); offline, a page falls back to /offline.
    { matcher: ({ url, sameOrigin }) => sameOrigin && isPrivatePath(url.pathname), handler: new NetworkOnly() },
    // Razorpay Checkout (P7-T02) always comes fresh from Razorpay, never from our cache.
    { matcher: ({ url }) => url.hostname === "razorpay.com" || url.hostname.endsWith(".razorpay.com"), handler: new NetworkOnly() },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      { url: "/hi/offline", matcher: ({ request }) => isDocument(request) && isHindi(request) },
      { url: "/en/offline", matcher: ({ request }) => isDocument(request) },
    ],
  },
});

serwist.addEventListeners();

// An older worker cached every page and API answer: drop the private ones (P6-T08).
self.addEventListener("activate", (event) => event.waitUntil(dropPrivateEntries<Request>(caches)));

// Web Push (P6-T02): show the notification; a tap opens its page in the app.
self.addEventListener("push", (event) => handlePush(self, event));
self.addEventListener("notificationclick", (event) => handleNotificationClick(self, event));
