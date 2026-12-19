import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJourneyRoute, routeFromWire, routeProgress, straightM, turnOf, type RouteWire } from "./route";

// P5-T04 (07 §5): distance left and the next turn on a made-up L-shaped route in Begusarai.

const KM = 1 / 111.195; // degrees of latitude per km (the same Earth as distanceKm)
const START = { lat: 25.43, lng: 86.11 };
const CORNER = { lat: START.lat - 1 * KM, lng: START.lng }; // 1 km south
const lngKm = 1 / (111.195 * Math.cos((CORNER.lat * Math.PI) / 180));
const HOME = { lat: CORNER.lat, lng: CORNER.lng + 0.5 * lngKm }; // then 500 m east

const WIRE: RouteWire = {
  path: [
    [START.lat, START.lng],
    [CORNER.lat, CORNER.lng],
    [HOME.lat, HOME.lng],
  ],
  steps: [
    { m: "depart", ...START },
    { m: "turn-left", ...CORNER },
    { m: "arrive", ...HOME },
  ],
  distanceM: 1500,
  durationS: 300,
  fetchedAt: "2026-12-19T10:00:00.000Z",
};
const route = routeFromWire(WIRE)!;
const south = (km: number) => ({ lat: START.lat - km * KM, lng: START.lng });

describe("routeFromWire", () => {
  it("turns pairs into points; nothing to draw → null", () => {
    expect(route.path[1]).toEqual(CORNER);
    expect(route.steps[1]).toEqual({ maneuver: "turn-left", at: CORNER });
    expect(routeFromWire(null)).toBeNull();
    expect(routeFromWire({ ...WIRE, path: [[START.lat, START.lng]] })).toBeNull();
  });
});

describe("turnOf", () => {
  it("maps Ola's maneuver words to our turns; anything else is straight on", () => {
    expect(
      ["turn-left", "turn-right", "turn-slight-left", "turn-slight-right", "turn-sharp-left", "turn-sharp-right", "uturn", "u-turn-right", "roundabout-left", "rotary", "arrive", "arrive-right", "keep-left", "fork-right", "ramp-left", "merge-right", "straight", "depart", "", "Turn-LEFT"].map(turnOf),
    ).toEqual(["left", "right", "slightLeft", "slightRight", "sharpLeft", "sharpRight", "uturn", "uturn", "roundabout", "roundabout", "arrive", "arrive", "slightLeft", "slightRight", "slightLeft", "slightRight", "straight", "straight", "straight", "left"]);
  });
});

describe("routeProgress", () => {
  it("at the start: the whole route left, the turn at the corner next (depart skipped)", () => {
    const p = routeProgress(route, START);
    expect(p.remainingM).toBeCloseTo(1500, -1);
    expect(p.offRoute).toBe(false);
    expect(p.next!.turn).toBe("left");
    expect(p.next!.inM).toBeCloseTo(1000, -1);
  });

  it("on the way, a little beside the road: the gap counts; past the corner the destination is next", () => {
    const p = routeProgress(route, { ...south(0.8), lng: START.lng + 0.02 * lngKm }); // 20 m east of the road
    expect(p.remainingM).toBeCloseTo(20 + 700, -1);
    expect(p.next!.inM).toBeCloseTo(200, -1);
    const after = routeProgress(route, { lat: CORNER.lat, lng: CORNER.lng + 0.1 * lngKm });
    expect(after.next).toEqual({ turn: "arrive", inM: expect.closeTo(400, -1) });
  });

  it("a turn just taken (within 10 m) is not next any more; at the end the destination is 0 m away", () => {
    expect(routeProgress(route, south(0.995)).next!.turn).toBe("arrive");
    expect(routeProgress(route, HOME).next).toEqual({ turn: "arrive", inM: 0 });
  });

  it("no turns from the provider: straight to the destination", () => {
    expect(routeProgress({ ...route, steps: [] }, START).next).toEqual({ turn: "arrive", inM: expect.closeTo(1500, -1) });
  });

  it("over 500 m from the route: off it, no next turn", () => {
    const p = routeProgress(route, { lat: START.lat, lng: START.lng - 0.6 * lngKm });
    expect(p.offRoute).toBe(true);
    expect(p.next).toBeNull();
  });

  it("straightM measures as the crow flies", () => {
    expect(straightM(START, CORNER)).toBeCloseTo(1000, -1);
  });
});

describe("fetchJourneyRoute", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = { status: "on_the_way", route: WIRE };

  it("the answer; 401 / 404 → gone; other failures → null", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(answer))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchJourneyRoute("b1")).toEqual(answer);
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/b1/route", { cache: "no-store", headers: { accept: "application/json" } });
    expect(await fetchJourneyRoute("b1")).toBe("gone");
    expect(await fetchJourneyRoute("b1")).toBe("gone");
    expect(await fetchJourneyRoute("b1")).toBeNull();
    expect(await fetchJourneyRoute("b1")).toBeNull();
  });
});
