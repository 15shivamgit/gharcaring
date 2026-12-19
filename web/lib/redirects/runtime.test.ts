import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FLUSH_EVERY_MS, findRedirect, flushHits, LOAD_TIMEOUT_MS, MAP_TTL_MS, markRedirectsStale, resetRedirectRuntime, type RedirectRow, type RedirectStore } from "./runtime";

// AC-T21 (09 §7.11): the proxy's in-memory map — loading, reloading, the 1 s give-up and batched hits.

const rows: RedirectRow[] = [
  { from: "/services/ac-repair", to: "/services/ac-service", status: 301 },
  { from: "/old", to: "/", status: 302 },
  { from: "/odd", to: "/x", status: 307 },
];

function store(overrides: Partial<RedirectStore> = {}) {
  return { load: vi.fn(async () => rows), flush: vi.fn(async () => {}), ...overrides };
}

const error = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  resetRedirectRuntime();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("findRedirect", () => {
  it("keeps the locale, or sends a bare path to the saved one", async () => {
    const s = store();
    expect(await findRedirect(s, "/hi/services/ac-repair/", "en", 1000)).toEqual({ pathname: "/hi/services/ac-service", status: 301 });
    expect(await findRedirect(s, "/services/ac-repair", "hi", 1000)).toEqual({ pathname: "/hi/services/ac-service", status: 301 });
    expect(await findRedirect(s, "/en/old", "en", 1000)).toEqual({ pathname: "/en", status: 302 });
    expect(await findRedirect(s, "/en/odd", "en", 1000)).toBeNull(); // an odd status is ignored
    expect(await findRedirect(s, "/en/nothing", "en", 1000)).toBeNull();
    expect(await findRedirect(s, "/en", "en", 1000)).toBeNull();
    expect(await findRedirect(s, "/", "en", 1000)).toBeNull();
    expect(s.load).toHaveBeenCalledTimes(1);
  });

  it("reloads in the background when old, and before the next lookup once marked stale", async () => {
    const load = vi.fn(async () => rows);
    const s = { load, flush: vi.fn(async () => {}) };
    await findRedirect(s, "/old", "en", 0);
    let release!: (v: RedirectRow[]) => void;
    load.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    // Old map: answered from memory while one reload runs.
    expect(await findRedirect(s, "/old", "en", MAP_TTL_MS + 1)).not.toBeNull();
    expect(await findRedirect(s, "/old", "en", MAP_TTL_MS + 2)).not.toBeNull();
    expect(s.load).toHaveBeenCalledTimes(2);
    release([]);
    await vi.waitFor(async () => expect(await findRedirect(s, "/old", "en", MAP_TTL_MS + 3)).toBeNull());

    load.mockResolvedValueOnce(rows);
    markRedirectsStale();
    expect(await findRedirect(s, "/old", "en", MAP_TTL_MS + 4)).not.toBeNull();
    expect(s.load).toHaveBeenCalledTimes(3);
  });

  it("skips redirects when the load fails or is slow", async () => {
    const failing = store({ load: vi.fn(async () => Promise.reject(new Error("down"))) });
    expect(await findRedirect(failing, "/old", "en", 0)).toBeNull();
    expect(error).toHaveBeenCalledWith("[redirects] load failed", "down");
    const odd = store({ load: vi.fn(async () => Promise.reject("odd")) });
    expect(await findRedirect(odd, "/old", "en", 0)).toBeNull();
    expect(error).toHaveBeenCalledWith("[redirects] load failed", "odd");

    vi.useFakeTimers();
    const slow = store({ load: vi.fn(() => new Promise<RedirectRow[]>(() => {})) });
    const pending = findRedirect(slow, "/old", "en", 0);
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
    expect(await pending).toBeNull();
  });
});

describe("hits", () => {
  it("are counted in memory and written in one batch", async () => {
    vi.useFakeTimers();
    const s = store();
    await findRedirect(s, "/old", "en", 1000);
    await findRedirect(s, "/hi/old", "en", 2000);
    await findRedirect(s, "/services/ac-repair", "en", 3000);
    expect(s.flush).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(FLUSH_EVERY_MS);
    expect(s.flush).toHaveBeenCalledTimes(1);
    expect(s.flush).toHaveBeenCalledWith([
      { from: "/old", hits: 2, lastHitAt: new Date(2000) },
      { from: "/services/ac-repair", hits: 1, lastHitAt: new Date(3000) },
    ]);
    await flushHits(s); // nothing left
    expect(s.flush).toHaveBeenCalledTimes(1);
  });

  it("a failed write is logged and dropped", async () => {
    const s = store({ flush: vi.fn(async () => Promise.reject(new Error("locked"))) });
    await findRedirect(s, "/old", "en", 1000);
    await flushHits(s);
    expect(error).toHaveBeenCalledWith("[redirects] hit count failed", "locked");
    const odd = store({ flush: vi.fn(async () => Promise.reject("odd")) });
    await findRedirect(odd, "/old", "en", 1000);
    await flushHits(odd);
    expect(error).toHaveBeenCalledWith("[redirects] hit count failed", "odd");
  });
});
