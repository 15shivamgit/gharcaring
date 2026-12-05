import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPEED_KMH,
  directionsDue,
  estimateEta,
  etaSpeedKmh,
  nearestOnRoute,
  observedSpeedKmh,
  routeLengthM,
  type LatLng,
  type Sample,
} from "./eta";

// P5-T05: the ETA maths (07-module-live-tracking §4) on made-up routes around Begusarai — on the
// route, off it, without one, and standing still — plus the Directions re-request rule.

const HOME = { lat: 25.4182, lng: 86.1272 };
const M_PER_DEG = (Math.PI * 6_371_000) / 180;
const cos = Math.cos((HOME.lat * Math.PI) / 180);
/** A point `north` m north and `east` m east of the home. */
const at = (north: number, east = 0): LatLng => ({ lat: HOME.lat + north / M_PER_DEG, lng: HOME.lng + east / (M_PER_DEG * cos) });
const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 5, 4, 30);

/** 5 km due south of the home, straight up to it (51 points, 100 m apart). */
const STRAIGHT = Array.from({ length: 51 }, (_, i) => at(-5000 + i * 100));
/** An L: 2 km east of a start point, then 3 km north to the home. */
const L_ROUTE = [at(-3000, 2000), at(-3000, 1000), at(-3000, 0), at(-2000, 0), at(-1000, 0), HOME];

describe("the route", () => {
  it("length, and the nearest point: how far off and how far along", () => {
    expect(routeLengthM(STRAIGHT)).toBeCloseTo(5000, 0);
    expect(routeLengthM(L_ROUTE)).toBeCloseTo(5000, -1); // 2 km + 3 km, the Earth's curve aside
    expect(routeLengthM([HOME])).toBe(0);

    const halfway = nearestOnRoute(STRAIGHT, at(-2500));
    expect(halfway.offsetM).toBeCloseTo(0, 3);
    expect(halfway.alongM).toBeCloseTo(2500, 0);
    // 200 m beside the route, between two points.
    const beside = nearestOnRoute(STRAIGHT, at(-2450, 200));
    expect(beside.offsetM).toBeCloseTo(200, 0);
    expect(beside.alongM).toBeCloseTo(2550, 0);
    // On the L's second leg.
    const corner = nearestOnRoute(L_ROUTE, at(-1500, 30));
    expect(corner.offsetM).toBeCloseTo(30, 0);
    expect(corner.alongM).toBeCloseTo(3500, -1);
    // Behind the start: the start is nearest.
    expect(nearestOnRoute(STRAIGHT, at(-5300))).toMatchObject({ alongM: 0 });
    expect(nearestOnRoute(STRAIGHT, at(-5300)).offsetM).toBeCloseTo(300, 0);
  });

  it("a route with repeated points or a single point still works", () => {
    expect(nearestOnRoute([at(-1000), at(-1000), HOME], at(-500)).alongM).toBeCloseTo(500, 0);
    expect(nearestOnRoute([HOME], at(-400)).offsetM).toBeCloseTo(400, 0);
  });
});

describe("speed", () => {
  const moving = (kmh: number, minutes: number): Sample[] =>
    Array.from({ length: minutes * 6 + 1 }, (_, i) => ({ ...at(-5000 + ((kmh * 1000) / 3600) * i * 10), at: T0 + i * 10_000 }));

  it("the average over the last 5 min of points", () => {
    const samples = moving(20, 3);
    expect(observedSpeedKmh(samples, T0 + 3 * MIN)).toBeCloseTo(20, 1);
    // Older points fall out of the window: 2 min slow, then 5 min fast.
    const slowThenFast = [...moving(5, 2).slice(0, -1), ...moving(25, 5).map((s) => ({ ...s, lat: s.lat + 600 / M_PER_DEG, at: s.at + 2 * MIN }))];
    expect(observedSpeedKmh(slowThenFast, T0 + 7 * MIN)).toBeCloseTo(25, 0);
  });

  it("less than a minute of points, or fewer than two → not measured", () => {
    expect(observedSpeedKmh([], T0)).toBeNull();
    expect(observedSpeedKmh([{ ...HOME, at: T0 }], T0)).toBeNull();
    expect(observedSpeedKmh(moving(20, 3).slice(0, 6), T0 + 50_000)).toBeNull(); // 50 s
    expect(observedSpeedKmh(moving(20, 3), T0 + 20 * MIN)).toBeNull(); // all too old
  });

  it("the ETA speed: measured, else 18 km/h, always within 10–30", () => {
    expect(etaSpeedKmh(null)).toBe(DEFAULT_SPEED_KMH);
    expect(etaSpeedKmh(22)).toBe(22);
    expect(etaSpeedKmh(0)).toBe(10); // standing still
    expect(etaSpeedKmh(55)).toBe(30);
  });
});

describe("estimateEta", () => {
  it("on the route: the rest of the route, rounded up to whole minutes", () => {
    const eta = estimateEta({ position: at(-2500), home: HOME, route: STRAIGHT, speedKmh: 18 });
    expect(eta).toMatchObject({ basis: "route", offRoute: false, nearby: false, minutes: 9 }); // 2.5 km at 300 m/min = 8.3 → 9
    expect(eta.distanceM).toBeCloseTo(2500, 0);
    // On the L's first leg the route is longer than the straight line.
    const lEta = estimateEta({ position: at(-3000, 1500), home: HOME, route: L_ROUTE, speedKmh: 25 });
    expect(lEta.distanceM).toBeCloseTo(4500, -1);
    expect(lEta.minutes).toBe(11); // 4.5 km at 416.7 m/min = 10.8
  });

  it("near the route (≤ 500 m): the gap to it is added", () => {
    const eta = estimateEta({ position: at(-2500, 400), home: HOME, route: STRAIGHT, speedKmh: 18 });
    expect(eta).toMatchObject({ basis: "route", offRoute: false });
    expect(eta.distanceM).toBeCloseTo(2900, 0);
  });

  it("off the route (> 500 m): straight line × 1.4, and time to ask Directions again", () => {
    const position = at(-2000, 800);
    const eta = estimateEta({ position, home: HOME, route: STRAIGHT, speedKmh: 18 });
    expect(eta).toMatchObject({ basis: "straight", offRoute: true, nearby: false });
    expect(eta.distanceM).toBeCloseTo(Math.hypot(2000, 800) * 1.4, -1);
    expect(eta.minutes).toBe(11); // 3016 m at 300 m/min = 10.05 → 11
  });

  it("no route (Directions failed or not fetched yet): straight line × 1.4", () => {
    for (const route of [null, [], [at(-3000)]]) {
      const eta = estimateEta({ position: at(-2900), home: HOME, route, speedKmh: 18 });
      expect(eta).toMatchObject({ basis: "straight", offRoute: false, minutes: 14 }); // 4.06 km at 300 m/min = 13.5
      expect(eta.distanceM).toBeCloseTo(4060, 0);
    }
  });

  it("standing still: counted as 10 km/h, so the ETA grows but never runs away", () => {
    const parked: Sample[] = Array.from({ length: 19 }, (_, i) => ({ ...at(-2500 + (i % 2) * 3), at: T0 + i * 10_000 })); // 3 min, GPS jitter
    const speed = etaSpeedKmh(observedSpeedKmh(parked, T0 + 3 * MIN));
    expect(speed).toBe(10);
    const eta = estimateEta({ position: at(-2400), home: HOME, route: STRAIGHT, speedKmh: speed });
    expect(eta.minutes).toBe(15); // 2.4 km at 166.7 m/min = 14.4
  });

  it("within 100 m of the home: nearby; never less than a minute", () => {
    expect(estimateEta({ position: at(-90), home: HOME, route: STRAIGHT, speedKmh: 18 })).toMatchObject({ nearby: true, minutes: 1 });
    expect(estimateEta({ position: HOME, home: HOME, route: null, speedKmh: 18 })).toMatchObject({ nearby: true, minutes: 1, distanceM: 0 });
    expect(estimateEta({ position: at(-101), home: HOME, route: null, speedKmh: 18 }).nearby).toBe(false);
  });
});

describe("directionsDue", () => {
  const due = (calls: number, lastCallAt: number | null, seconds: number, offRoute = false) =>
    directionsDue({ calls, lastCallAt }, { now: T0 + seconds * 1000, offRoute });

  it("the first time; then off the route after a minute, or every 5 min", () => {
    expect(due(0, null, 0)).toBe(true);
    expect(due(1, T0, 59, true)).toBe(false); // never two within a minute
    expect(due(1, T0, 60, true)).toBe(true);
    expect(due(1, T0, 299)).toBe(false);
    expect(due(1, T0, 300)).toBe(true);
  });

  it("never more than 6 calls per booking", () => {
    expect(due(5, T0, 600, true)).toBe(true);
    expect(due(6, T0, 600, true)).toBe(false);
    expect(due(6, null, 0)).toBe(false);
  });
});
