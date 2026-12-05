import { bearingDeg, distanceKm } from "@/lib/utils/geo";
import type { PositionLike } from "./sender";

/*
 * Replays a recorded ride as if a phone's GPS were reporting it (07 §9, P5-T08): the dev-only
 * GPS simulator feeds these positions into the same sender as the partner app's JourneyTracker.
 */

/** One point of a ride, `t` seconds after the start. */
export type RoutePoint = { lat: number; lng: number; t: number };
export type RecordedRoute = { name: string; points: readonly RoutePoint[] };

/** How often the replay reports a position (a phone's GPS reports about once a second). */
export const REPLAY_TICK_MS = 1_000;
export const REPLAY_SPEEDS = [1, 5] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];
/** What a phone reports outdoors with a good fix. */
export const REPLAY_ACCURACY_M = 8;

/** At least two points, starting at t = 0, times strictly increasing, real coordinates. */
export function isValidRoute(route: RecordedRoute): boolean {
  const { points } = route;
  if (points.length < 2 || points[0]!.t !== 0) return false;
  return points.every(
    (p, i) =>
      Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && (i === 0 || p.t > points[i - 1]!.t),
  );
}

export function routeDurationMs(route: RecordedRoute): number {
  return route.points.at(-1)!.t * 1000;
}

export type RoutePosition = { lat: number; lng: number; heading: number | null; speed: number; done: boolean };

/**
 * Where the ride is `elapsedMs` after the start: between two points by time, with the heading and
 * speed (m/s) of that stretch — no heading while standing. From the end on: the last point,
 * standing, `done`.
 */
export function positionOnRoute(route: RecordedRoute, elapsedMs: number): RoutePosition {
  const { points } = route;
  const s = Math.max(0, elapsedMs) / 1000;
  const last = points.at(-1)!;
  if (s >= last.t) return { lat: last.lat, lng: last.lng, heading: null, speed: 0, done: true };
  let i = 0;
  while (points[i + 1]!.t <= s) i += 1;
  const a = points[i]!;
  const b = points[i + 1]!;
  const f = (s - a.t) / (b.t - a.t);
  const metres = distanceKm(a, b) * 1000;
  return {
    lat: a.lat + (b.lat - a.lat) * f,
    lng: a.lng + (b.lng - a.lng) * f,
    heading: metres > 0 ? bearingDeg(a, b) : null,
    speed: metres / (b.t - a.t),
    done: false,
  };
}

export type RouteReplayOptions = {
  route: RecordedRoute;
  /** 1 = real time; 5 = the ride goes five times as fast. */
  speed: number;
  /** Where to start (ms into the ride), e.g. to resume after a pause. */
  fromMs?: number;
  /** Every tick: a position as `watchPosition` gives it, how far into the ride it is, and the plain route position. */
  onPosition: (position: PositionLike, elapsedMs: number, here: RoutePosition) => void;
  /** Once, when the end of the ride is reached. The replay goes on reporting the last point. */
  onDone?: () => void;
  now?: () => number;
};

export type RouteReplay = {
  setSpeed: (speed: number) => void;
  /** Stops for good; start a new replay with `fromMs` to resume. */
  stop: () => void;
  readonly elapsedMs: number;
};

/**
 * Reports a position at once and then every second, the ride clock moving `speed` times as fast.
 * After the end it keeps reporting the last point (a phone at the door keeps reporting too).
 */
export function createRouteReplay({ route, speed, fromMs = 0, onPosition, onDone, now = Date.now }: RouteReplayOptions): RouteReplay {
  if (!isValidRoute(route)) throw new Error(`Invalid route: ${route.name}`);
  const duration = routeDurationMs(route);
  let elapsed = Math.min(Math.max(fromMs, 0), duration);
  let factor = speed;
  let ended = false;

  function report() {
    const p = positionOnRoute(route, elapsed);
    const coords = { latitude: p.lat, longitude: p.lng, accuracy: REPLAY_ACCURACY_M, heading: p.heading, speed: p.speed };
    onPosition({ coords, timestamp: now() }, elapsed, p);
    if (p.done && !ended) {
      ended = true;
      onDone?.();
    }
  }

  report();
  const timer = setInterval(() => {
    elapsed = Math.min(elapsed + REPLAY_TICK_MS * factor, duration);
    report();
  }, REPLAY_TICK_MS);

  return {
    setSpeed(n) {
      factor = n;
    },
    stop() {
      clearInterval(timer);
    },
    get elapsedMs() {
      return elapsed;
    },
  };
}
