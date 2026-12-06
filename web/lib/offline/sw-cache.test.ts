import { describe, expect, it } from "vitest";
import { dropPrivateEntries, isPrivatePath } from "./sw-cache";

// P6-T08 (ADR-031): the service worker never keeps private pages or API answers.

describe("isPrivatePath", () => {
  it("APIs and the signed-in apps' pages, with or without the language", () => {
    for (const path of [
      "/api/files/abc",
      "/api/notifications/unread",
      "/en/app",
      "/hi/app/bookings/01a2",
      "/en/partner/jobs",
      "/en/admin",
      "/hi/login/verify",
      "/en/track",
      "/app",
      "/partner/profile",
    ]) {
      expect(isPrivatePath(path), path).toBe(true);
    }
  });

  it("public pages, the offline page and static files are not", () => {
    for (const path of ["/", "/en", "/hi/services/ac-repair", "/en/offline", "/en/about", "/en/application", "/en/apps", "/_next/static/a.js", "/icons/192.png", "/apis"]) {
      expect(isPrivatePath(path), path).toBe(false);
    }
  });
});

function fakeStorage(entries: Record<string, string[]>) {
  const stored = new Map(Object.entries(entries).map(([name, urls]) => [name, urls.map((url) => ({ url }))]));
  return {
    stored,
    storage: {
      has: async (name: string) => stored.has(name),
      open: async (name: string) => ({
        keys: async () => [...stored.get(name)!],
        delete: async (request: { url: string }) => {
          const list = stored.get(name)!;
          const at = list.indexOf(request as { url: string });
          if (at < 0) return false;
          list.splice(at, 1);
          return true;
        },
      }),
    },
  };
}

describe("dropPrivateEntries", () => {
  it("removes private entries from the runtime caches only, keeps public ones and other caches", async () => {
    const { stored, storage } = fakeStorage({
      others: ["https://x.in/en/app", "https://x.in/en", "https://x.in/hi/partner/jobs/1?x=1"],
      "pages-rsc": ["https://x.in/en/app/bookings?_rsc=1", "https://x.in/en/services/ac-repair?_rsc=1"],
      apis: ["https://x.in/api/files/f1", "https://x.in/api/notifications/unread"],
      "serwist-precache-v2": ["https://x.in/en/offline", "https://x.in/api/health"],
    });
    expect(await dropPrivateEntries(storage)).toBe(5);
    expect(stored.get("others")!.map((r) => r.url)).toEqual(["https://x.in/en"]);
    expect(stored.get("pages-rsc")!.map((r) => r.url)).toEqual(["https://x.in/en/services/ac-repair?_rsc=1"]);
    expect(stored.get("apis")).toEqual([]);
    expect(stored.get("serwist-precache-v2")).toHaveLength(2);
  });

  it("nothing cached: nothing to do; an entry already gone is not counted", async () => {
    expect(await dropPrivateEntries(fakeStorage({}).storage)).toBe(0);
    const { storage } = fakeStorage({ apis: ["https://x.in/api/a"] });
    const racing = { ...storage, open: async (name: string) => ({ ...(await storage.open(name)), delete: async () => false }) };
    expect(await dropPrivateEntries(racing)).toBe(0);
  });
});
