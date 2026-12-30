import { afterEach, beforeEach, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => ({ updateTag: vi.fn(), revalidateTag: vi.fn() }));
const server = vi.hoisted(() => ({ after: vi.fn<(work: () => Promise<void>) => void>() }));
vi.mock("next/cache", () => cache);
vi.mock("next/server", () => server);

import { expireTags, expireTagsFromRoute, IN_FLIGHT_MS } from "./expire-tags";

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
});
afterEach(() => vi.useRealTimers());

it("expires the tags at once, and again when a render that began before the save has ended", async () => {
  expireTags("catalog", "plans");
  expect(cache.updateTag.mock.calls).toEqual([["catalog"], ["plans"]]);
  expect(cache.revalidateTag).not.toHaveBeenCalled();

  const done = server.after.mock.calls[0]![0]();
  await vi.advanceTimersByTimeAsync(IN_FLIGHT_MS - 1);
  expect(cache.revalidateTag).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await done;
  expect(cache.revalidateTag.mock.calls).toEqual([
    ["catalog", { expire: 0 }],
    ["plans", { expire: 0 }],
  ]);
});

it("a route handler can't use updateTag", async () => {
  expireTagsFromRoute("cms:page:terms");
  expect(cache.updateTag).not.toHaveBeenCalled();
  expect(cache.revalidateTag).toHaveBeenCalledTimes(1);

  const done = server.after.mock.calls[0]![0]();
  await vi.advanceTimersByTimeAsync(IN_FLIGHT_MS);
  await done;
  expect(cache.revalidateTag).toHaveBeenCalledTimes(2);
});

it("nothing to expire: no work after the response; outside a request it still expires at once", () => {
  expireTagsFromRoute();
  expect(server.after).not.toHaveBeenCalled();

  server.after.mockImplementation(() => {
    throw new Error("outside a request scope");
  });
  expireTags("settings");
  expect(cache.updateTag).toHaveBeenCalledWith("settings");
});
