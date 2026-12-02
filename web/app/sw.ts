/// <reference lib="webworker" />
import { defaultCache } from "@serwist/turbopack/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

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
  runtimeCaching: defaultCache,
  fallbacks: {
    entries: [
      { url: "/hi/offline", matcher: ({ request }) => isDocument(request) && isHindi(request) },
      { url: "/en/offline", matcher: ({ request }) => isDocument(request) },
    ],
  },
});

serwist.addEventListeners();
