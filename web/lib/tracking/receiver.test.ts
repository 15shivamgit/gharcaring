import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JourneyLocation } from "./live";
import {
  addSample,
  createLocationPoller,
  fetchJourneyLocation,
  liveView,
  minutesAgo,
  pollDelayMs,
  RECEIVE_BACKOFF_MS,
  RECEIVE_POLL_MS,
  serverNow,
  type LocationPoll,
} from "./receiver";

// P5-T06 (07 §4): the customer's side — polling, speed samples, what the card shows.

const T = Date.parse("2026-12-06T10:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const HOME = { lat: 25.4182, lng: 86.1272 };
const SOUTH_2KM = 25.4002; // ~2 km south of HOME: straight 2 km × 1.4 = 2.8 km

function loc(lat: number | null, { updated = T, server = T, status = "on_the_way" }: { updated?: number; server?: number; status?: JourneyLocation["status"] } = {}): JourneyLocation {
  return {
    status,
    position: lat === null ? null : { lat, lng: HOME.lng, heading: 0, speedKmh: 18, accuracyM: 10 },
    updatedAt: lat === null ? null : iso(updated),
    serverTime: iso(server),
  };
}

const view = (location: JourneyLocation, extra: Partial<Parameters<typeof liveView>[0]> = {}) =>
  liveView({ location, receivedAt: 0, now: 0, home: HOME, journeyStartedAt: null, samples: [], ...extra });

describe("small rules", () => {
  it("polls every 10 s, every 30 s after 3 failures in a row", () => {
    expect([0, 2, 3, 9].map(pollDelayMs)).toEqual([RECEIVE_POLL_MS, RECEIVE_POLL_MS, RECEIVE_BACKOFF_MS, RECEIVE_BACKOFF_MS]);
  });

  it("the server's clock: its answer time plus the time since, never minus", () => {
    expect(serverNow(loc(1), 1000, 6000)).toBe(T + 5000);
    expect(serverNow(loc(1), 6000, 1000)).toBe(T); // this device's clock went back
  });

  it("minutes ago: whole, at least 1", () => {
    expect([0, 61_000, 150_000].map(minutesAgo)).toEqual([1, 1, 2]);
  });

  it("samples: one per new point, the last 5 min of them", () => {
    const first = addSample([], loc(25.4, { updated: T }));
    expect(first).toEqual([{ lat: 25.4, lng: HOME.lng, at: T }]);
    expect(addSample(first, loc(null))).toBe(first);
    expect(addSample(first, loc(25.41, { updated: T }))).toBe(first); // the same point polled again
    expect(addSample(first, loc(25.41, { updated: T - 1000 }))).toBe(first);
    const second = addSample(first, loc(25.401, { updated: T + 240_000 }));
    expect(second.map((s) => s.at)).toEqual([T, T + 240_000]);
    expect(addSample(second, loc(25.402, { updated: T + 360_000 })).map((s) => s.at)).toEqual([T + 240_000, T + 360_000]);
  });
});

describe("liveView", () => {
  it("not live: nothing; arrived: the banner", () => {
    expect(view(loc(null, { status: "inspecting" }))).toEqual({ kind: "ended" });
    expect(view(loc(SOUTH_2KM, { status: "arrived" }))).toEqual({ kind: "arrived" });
  });

  it("no point yet: waiting, Call after a minute, 'not available' after 5 min (from the journey start)", () => {
    expect(view(loc(null))).toEqual({ kind: "waiting", call: false });
    expect(view(loc(null), { journeyStartedAt: iso(T - 30_000) })).toEqual({ kind: "waiting", call: false });
    expect(view(loc(null), { journeyStartedAt: iso(T - 90_000) })).toEqual({ kind: "waiting", call: true });
    expect(view(loc(null), { journeyStartedAt: iso(T - 360_000) })).toEqual({ kind: "lost" });
  });

  it("a fresh point: straight line × 1.4 at 18 km/h until a minute of points is seen", () => {
    expect(view(loc(SOUTH_2KM, { updated: T - 10_000 }))).toEqual({
      kind: "live",
      ageMs: 10_000,
      eta: { distanceM: expect.closeTo(2802, -1), minutes: 10, basis: "straight", offRoute: false, nearby: false },
    });
  });

  it("with the route: the road distance while near it, the straight line once > 500 m off (P5-T06)", () => {
    // A dog-leg: ~500 m east, 2 km north, ~500 m back west to the home.
    const east = HOME.lng + 0.005;
    const route = [
      { lat: SOUTH_2KM, lng: HOME.lng },
      { lat: SOUTH_2KM, lng: east },
      { lat: HOME.lat, lng: east },
      HOME,
    ];
    const on = view(loc(SOUTH_2KM, { updated: T - 10_000 }), { route });
    expect(on).toMatchObject({ kind: "live", eta: { basis: "route", offRoute: false } });
    expect((on as { eta: { distanceM: number } }).eta.distanceM).toBeGreaterThan(2900); // ~2 km + 2 × 0.5 km
    const off = view(loc(SOUTH_2KM, { updated: T - 10_000 }), { route: [{ lat: HOME.lat, lng: HOME.lng + 0.02 }, HOME] });
    expect(off).toMatchObject({ kind: "live", eta: { basis: "straight", offRoute: true } });
  });

  it("the observed speed counts (1 km in 2 min → 30 km/h)", () => {
    const samples = [
      { lat: 25.3912, lng: HOME.lng, at: T - 120_000 },
      { lat: SOUTH_2KM, lng: HOME.lng, at: T },
    ];
    const v = view(loc(SOUTH_2KM), { samples });
    expect(v).toMatchObject({ kind: "live", eta: { minutes: 6 } });
  });

  it("within 100 m: nearby; no home pin: no ETA", () => {
    expect(view(loc(25.4176))).toMatchObject({ eta: { nearby: true } });
    expect(view(loc(SOUTH_2KM), { home: null })).toEqual({ kind: "live", ageMs: 0, eta: null });
  });

  it("over a minute old: stale; over 5 min: not available — measured on the server's clock", () => {
    expect(view(loc(SOUTH_2KM, { updated: T - 90_000 }))).toMatchObject({ kind: "stale", ageMs: 90_000 });
    expect(view(loc(SOUTH_2KM, { updated: T - 301_000 }))).toEqual({ kind: "lost" });
    // A phone an hour fast: only the gap since the answer counts (here 70 s).
    const hourAhead = Date.parse("2026-12-06T11:00:00.000Z");
    expect(view(loc(SOUTH_2KM, { updated: T - 10_000 }), { receivedAt: hourAhead, now: hourAhead + 70_000 })).toMatchObject({ kind: "stale", ageMs: 80_000 });
    expect(view(loc(SOUTH_2KM, { updated: T + 2000 }))).toMatchObject({ ageMs: 0 }); // never negative
  });
});

describe("fetchJourneyLocation", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (res: Response | Error) => vi.stubGlobal("fetch", vi.fn(async () => (res instanceof Error ? Promise.reject(res) : res)));

  it("the answer, 'gone' on 401 / 404, null on anything else", async () => {
    answer(Response.json(loc(25.4)));
    expect(await fetchJourneyLocation("b1")).toEqual(loc(25.4));
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/bookings/b1/location", { cache: "no-store", headers: { accept: "application/json" } });
    for (const status of [401, 404]) {
      answer(new Response(null, { status }));
      expect(await fetchJourneyLocation("b1")).toBe("gone");
    }
    answer(new Response(null, { status: 503 }));
    expect(await fetchJourneyLocation("b1")).toBeNull();
    answer(new Response("<html>", { status: 200 }));
    expect(await fetchJourneyLocation("b1")).toBeNull();
    answer(new TypeError("Failed to fetch"));
    expect(await fetchJourneyLocation("b1")).toBeNull();
  });
});

describe("createLocationPoller", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function fakeDoc(initial: DocumentVisibilityState = "visible") {
    let state = initial;
    const listeners = new Set<() => void>();
    return {
      get visibilityState() {
        return state;
      },
      addEventListener: (_: string, l: () => void) => void listeners.add(l),
      removeEventListener: (_: string, l: () => void) => void listeners.delete(l),
      set(next: DocumentVisibilityState) {
        state = next;
        listeners.forEach((l) => l());
      },
      listeners,
    };
  }

  function start(answers: (LocationPoll | Error)[], doc = fakeDoc()) {
    const queue = [...answers];
    const fetchLocation = vi.fn(async (): Promise<LocationPoll> => {
      const next = queue.length > 1 ? queue.shift()! : queue[0]!;
      if (next instanceof Error) throw next;
      return next;
    });
    const onLocation = vi.fn();
    const onGone = vi.fn();
    const poller = createLocationPoller({ fetchLocation, onLocation, onGone, doc: doc as unknown as Document, now: () => 42 });
    return { fetchLocation, onLocation, onGone, poller, doc };
  }

  it("at once, then every 10 s; each answer with this device's time", async () => {
    const { fetchLocation, onLocation } = start([loc(25.4)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchLocation).toHaveBeenCalledTimes(1);
    expect(onLocation).toHaveBeenCalledWith(loc(25.4), 42);
    await vi.advanceTimersByTimeAsync(RECEIVE_POLL_MS);
    expect(fetchLocation).toHaveBeenCalledTimes(2);
  });

  it("3 failures in a row → every 30 s; an answer → every 10 s again (a thrown error is a failure)", async () => {
    const { fetchLocation } = start([null, new Error("boom"), null, loc(25.4)]);
    await vi.advanceTimersByTimeAsync(20_000); // at 0, 10 s, 20 s: three failures
    expect(fetchLocation).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(fetchLocation).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1000); // 30 s later: an answer
    expect(fetchLocation).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(RECEIVE_POLL_MS);
    expect(fetchLocation).toHaveBeenCalledTimes(5);
  });

  it("hidden: no polling; visible again: at once", async () => {
    const { fetchLocation, doc } = start([loc(25.4)], fakeDoc("hidden"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLocation).not.toHaveBeenCalled();
    doc.set("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchLocation).toHaveBeenCalledTimes(1);
    doc.set("hidden");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLocation).toHaveBeenCalledTimes(1);
  });

  it("a status that isn't live is reported, then polling stops", async () => {
    const { fetchLocation, onLocation, doc } = start([loc(null, { status: "inspecting" })]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onLocation).toHaveBeenCalledTimes(1);
    expect(fetchLocation).toHaveBeenCalledTimes(1);
    expect(doc.listeners.size).toBe(0);
  });

  it("gone: stops and says so", async () => {
    const { fetchLocation, onGone, doc } = start(["gone"]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(fetchLocation).toHaveBeenCalledTimes(1);
    expect(doc.listeners.size).toBe(0);
  });

  it("hidden while a request is out: nothing scheduled after it; stopped from the answer's callback: nothing either", async () => {
    let release!: (v: LocationPoll) => void;
    const doc = fakeDoc();
    const fetchLocation = vi.fn(() => new Promise<LocationPoll>((r) => (release = r)));
    createLocationPoller({ fetchLocation, onLocation: vi.fn(), onGone: vi.fn(), doc: doc as unknown as Document });
    doc.set("hidden");
    release(loc(25.4));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchLocation).toHaveBeenCalledTimes(1);

    const { poller, fetchLocation: again, onLocation } = start([loc(25.4)]);
    onLocation.mockImplementation(() => poller.stop());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("stopped while a request is out: its answer is ignored; one request at a time", async () => {
    let release!: (v: LocationPoll) => void;
    const doc = fakeDoc();
    const onLocation = vi.fn();
    const fetchLocation = vi.fn(() => new Promise<LocationPoll>((r) => (release = r)));
    const poller = createLocationPoller({ fetchLocation, onLocation, onGone: vi.fn(), doc: doc as unknown as Document });
    doc.set("visible"); // a visibility change while the request is out: no second request
    expect(fetchLocation).toHaveBeenCalledTimes(1);
    poller.stop();
    release(loc(25.4));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onLocation).not.toHaveBeenCalled();
    expect(fetchLocation).toHaveBeenCalledTimes(1);
  });
});
