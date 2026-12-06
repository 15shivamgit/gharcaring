/*
 * What the service worker must never keep (ADR-031, 02 §8): API answers and the signed-in apps'
 * pages hold one person's data (bookings, start codes, ID documents), and the worker's caches
 * outlive the session and are shared by everyone using the phone. Kept out of app/sw.ts so it can
 * be tested.
 */

const PRIVATE_PAGES = /^\/(?:(?:en|hi)\/)?(?:app|partner|admin|login|track)(?:\/|$)/;

/** A same-origin path whose answer belongs to one signed-in person (or may, like `/track`). */
export function isPrivatePath(pathname: string): boolean {
  return pathname.startsWith("/api/") || PRIVATE_PAGES.test(pathname);
}

/** The caches Serwist's default rules put runtime answers in (not the precache). */
export const RUNTIME_CACHES = ["pages", "pages-rsc", "pages-rsc-prefetch", "others", "apis"] as const;

type CacheLike<R extends { url: string }> = { keys(): Promise<readonly R[]>; delete(request: R): Promise<boolean> };
type CacheStorageLike<R extends { url: string }> = { has(name: string): Promise<boolean>; open(name: string): Promise<CacheLike<R>> };

/** Deletes the private entries an older worker cached (it cached every page and API); returns how many. */
export async function dropPrivateEntries<R extends { url: string }>(storage: CacheStorageLike<R>): Promise<number> {
  let dropped = 0;
  for (const name of RUNTIME_CACHES) {
    if (!(await storage.has(name))) continue;
    const cache = await storage.open(name);
    for (const request of await cache.keys()) {
      if (isPrivatePath(new URL(request.url).pathname) && (await cache.delete(request))) dropped++;
    }
  }
  return dropped;
}
