import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import begusarai1 from "@/tests/fixtures/routes/begusarai-1.json";
import { distanceKm } from "@/lib/utils/geo";
import { createRouteReplay, isValidRoute, positionOnRoute, REPLAY_ACCURACY_M, routeDurationMs, type RecordedRoute } from "./replay";
import type { PositionLike } from "./sender";

// P5-T08 (07 §9): a recorded ride replayed as GPS positions for the dev simulator.

/** North 300 m in 30 s (10 m/s), 30 s standing, then east. */
const ROUTE: RecordedRoute = {
  name: "test",
  points: [
    { lat: 25.4, lng: 86.1, t: 0 },
    { lat: 25.4027, lng: 86.1, t: 30 },
    { lat: 25.4027, lng: 86.1, t: 60 },
    { lat: 25.4027, lng: 86.103, t: 90 },
  ],
};

describe("isValidRoute", () => {
  it("the built-in route is valid; broken ones are not", () => {
    expect(isValidRoute(begusarai1)).toBe(true);
    expect(isValidRoute(ROUTE)).toBe(true);
    const p = ROUTE.points;
    expect(isValidRoute({ name: "one point", points: [p[0]!] })).toBe(false);
    expect(isValidRoute({ name: "late start", points: [{ ...p[0]!, t: 1 }, p[1]!] })).toBe(false);
    expect(isValidRoute({ name: "time going back", points: [p[0]!, p[1]!, { ...p[2]!, t: 30 }] })).toBe(false);
    expect(isValidRoute({ name: "no such place", points: [p[0]!, { ...p[1]!, lat: 91 }] })).toBe(false);
    expect(isValidRoute({ name: "no such place", points: [p[0]!, { ...p[1]!, lng: -181 }] })).toBe(false);
    expect(isValidRoute({ name: "NaN", points: [p[0]!, { ...p[1]!, lng: Number.NaN }] })).toBe(false);
  });

  it("the built-in route: ~3.5 km in ~11.6 min, never faster than 25 km/h, with a stop, ending at the e2e pin", () => {
    const pts = begusarai1.points;
    let metres = 0;
    let stopped = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = distanceKm(pts[i - 1]!, pts[i]!) * 1000;
      metres += d;
      expect((d / (pts[i]!.t - pts[i - 1]!.t)) * 3.6).toBeLessThan(25);
      if (d < 1) stopped += pts[i]!.t - pts[i - 1]!.t; // (the stop's last point is rounded 0.2 m on)
    }
    expect(metres).toBeGreaterThan(3400);
    expect(metres).toBeLessThan(3600);
    expect(stopped).toBeCloseTo(40, 6);
    expect(routeDurationMs(begusarai1)).toBe(698_400);
    expect(pts.at(-1)).toMatchObject({ lat: 25.4182, lng: 86.1272 });
  });
});

describe("positionOnRoute", () => {
  it("between two points by time, with that stretch's heading and speed", () => {
    expect(positionOnRoute(ROUTE, 0)).toEqual({ lat: 25.4, lng: 86.1, heading: 0, speed: expect.closeTo(10, 0), done: false });
    const mid = positionOnRoute(ROUTE, 15_000);
    expect(mid.lat).toBeCloseTo(25.40135, 6);
    expect(mid.heading).toBeCloseTo(0, 6);
    expect(mid.speed).toBeCloseTo(10, 0);
    expect(positionOnRoute(ROUTE, -5000)).toEqual(positionOnRoute(ROUTE, 0));
  });

  it("standing: no heading, speed 0; east: heading 90", () => {
    expect(positionOnRoute(ROUTE, 45_000)).toEqual({ lat: 25.4027, lng: 86.1, heading: null, speed: 0, done: false });
    expect(positionOnRoute(ROUTE, 75_000).heading).toBeCloseTo(90, 0);
  });

  it("from the end on: the last point, standing, done", () => {
    const end = { lat: 25.4027, lng: 86.103, heading: null, speed: 0, done: true };
    expect(positionOnRoute(ROUTE, 90_000)).toEqual(end);
    expect(positionOnRoute(ROUTE, 500_000)).toEqual(end);
  });
});

describe("createRouteReplay", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function run(options: Partial<Parameters<typeof createRouteReplay>[0]> = {}) {
    const seen: { position: PositionLike; ms: number }[] = [];
    const onDone = vi.fn();
    const replay = createRouteReplay({ route: ROUTE, speed: 1, onPosition: (position, ms) => seen.push({ position, ms }), onDone, now: () => 1234, ...options });
    return { seen, onDone, replay, ms: () => seen.map((s) => s.ms) };
  }

  it("reports at once, then every second, as watchPosition would", () => {
    const { seen, ms, replay } = run();
    expect(seen[0]!.position).toEqual({ coords: { latitude: 25.4, longitude: 86.1, accuracy: REPLAY_ACCURACY_M, heading: 0, speed: expect.closeTo(10, 0) }, timestamp: 1234 });
    vi.advanceTimersByTime(3000);
    expect(ms()).toEqual([0, 1000, 2000, 3000]);
    expect(replay.elapsedMs).toBe(3000);
  });

  it("5×: five seconds of ride a second; the speed can change on the way", () => {
    const { ms, replay } = run({ speed: 5 });
    vi.advanceTimersByTime(2000);
    replay.setSpeed(1);
    vi.advanceTimersByTime(2000);
    expect(ms()).toEqual([0, 5000, 10_000, 11_000, 12_000]);
  });

  it("resumes where asked, within the ride", () => {
    expect(run({ fromMs: 45_000 }).ms()).toEqual([45_000]);
    expect(run({ fromMs: -1 }).ms()).toEqual([0]);
    expect(run({ fromMs: 999_000 }).ms()).toEqual([90_000]);
  });

  it("at the end: done once, and the last point keeps coming, standing", () => {
    const { seen, onDone } = run({ speed: 5, fromMs: 80_000 });
    vi.advanceTimersByTime(5000);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(seen.slice(-3).map((s) => s.position.coords)).toEqual(Array(3).fill({ latitude: 25.4027, longitude: 86.103, accuracy: REPLAY_ACCURACY_M, heading: null, speed: 0 }));
  });

  it("stop ends it; a broken route is refused; the real clock by default", () => {
    vi.setSystemTime(5555);
    const { seen, replay } = run({ now: undefined });
    expect(seen[0]!.position.timestamp).toBe(5555);
    replay.stop();
    vi.advanceTimersByTime(10_000);
    expect(seen).toHaveLength(1);
    expect(() => run({ route: { name: "empty", points: [] } })).toThrow("Invalid route: empty");
    expect(run({ onDone: undefined, fromMs: 90_000 }).ms()).toEqual([90_000]); // no onDone: fine
  });
});
