import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import type { JourneyLocation } from "@/lib/tracking/live";
import { JourneyLive } from "./journey-live";

// P5-T06 (07 §4): the customer's live tracking card. fetch and the clock are faked; the poller's
// own rules are in lib/tracking/receiver.test.ts.

const { router, refresh } = vi.hoisted(() => {
  const refresh = vi.fn();
  return { refresh, router: { refresh } };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const map = vi.hoisted(() => ({ props: null as Record<string, unknown> | null, renders: 0 }));
vi.mock("@/components/booking/tracking-map", () => ({
  TrackingMap: (p: Record<string, unknown>) => {
    map.props = p;
    map.renders += 1;
    return <div data-testid="fake-tracking-map" />;
  },
}));

const t = en.bookings.live;
const HOME = { lat: 25.4182, lng: 86.1272 };
const SOUTH_2KM = 25.4002;
const T = Date.parse("2026-12-06T10:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

function loc(lat: number | null, { updated = Date.now(), status = "on_the_way" }: { updated?: number; status?: JourneyLocation["status"] } = {}): JourneyLocation {
  return {
    status,
    position: lat === null ? null : { lat, lng: HOME.lng, heading: 0, speedKmh: 18, accuracyM: 10 },
    updatedAt: lat === null ? null : iso(updated),
    serverTime: iso(Date.now()), // the server answers "now"
  };
}

/** What the server answers on each poll (computed when asked, so its clock moves with the fake one). */
let answer: () => Response;
/** What `…/route` answers (P5-T06). */
let routeAnswer: () => Response = () => Response.json({ status: "on_the_way", route: null });
const fetchMock = vi.fn(async (url: string, ..._rest: unknown[]) => (url.endsWith("/route") ? routeAnswer() : answer()));
const locationCalls = () => fetchMock.mock.calls.filter(([url]) => url.endsWith("/location")).length;
const routeCalls = () => fetchMock.mock.calls.filter(([url]) => url.endsWith("/route")).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  map.props = null;
  routeAnswer = () => Response.json({ status: "on_the_way", route: null });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

type Props = Parameters<typeof JourneyLive>[0];
const props = (over: Partial<Props> = {}): Props => ({
  bookingId: "b1",
  initial: loc(SOUTH_2KM),
  home: HOME,
  journeyStartedAt: iso(T - 60_000),
  phone: "+919876543210",
  startCode: "4821",
  locale: "en",
  t,
  ...over,
});

async function show(over: Partial<Props> = {}) {
  const view = render(<JourneyLive {...props(over)} />);
  await act(() => vi.advanceTimersByTimeAsync(0)); // the first poll, at once
  return view;
}

const eta = () => screen.getByTestId("journey-eta");

describe("JourneyLive", () => {
  it("server HTML: the ETA as the page read it, nothing fetched", () => {
    const html = renderToString(<JourneyLive {...props()} />);
    expect(html).toContain("~10 min · 2.8 km");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("polls at once and every 10 s; the ETA follows the technician", async () => {
    answer = () => Response.json(loc(25.4092));
    await show();
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/b1/location", expect.objectContaining({ cache: "no-store" }));
    expect(eta()).toHaveTextContent("~5 min · 1.4 km");
    expect(screen.getByTestId("journey-live")).toHaveAttribute("data-kind", "live");
    expect(screen.queryByTestId("journey-call")).toBeNull(); // fresh: no Call here (the technician card has one)

    answer = () => Response.json(loc(25.4176));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(locationCalls()).toBe(2);
    expect(eta()).toHaveTextContent("Your technician is nearby");
  });

  it("no new point: 'Last updated' with Call after a minute, 'not available' after 5 min", async () => {
    const lastPoint = Date.now();
    answer = () => Response.json(loc(SOUTH_2KM, { updated: lastPoint }));
    await show();
    await act(() => vi.advanceTimersByTimeAsync(70_000));
    expect(screen.getByTestId("journey-updated")).toHaveTextContent("Last updated 1 min ago");
    expect(eta()).toHaveTextContent("~10 min · 2.8 km");
    expect(screen.getByTestId("journey-call")).toHaveAttribute("href", "tel:+919876543210");
    expect(screen.getByTestId("journey-call")).toHaveTextContent("Call technician");

    await act(() => vi.advanceTimersByTimeAsync(240_000));
    expect(eta()).toHaveTextContent("Location not available right now");
    expect(screen.getByTestId("journey-call")).toBeInTheDocument();
  });

  it("no point yet: waiting, with Call once the journey is a minute old; no number, no Call", async () => {
    answer = () => Response.json(loc(null));
    await show({ initial: loc(null), journeyStartedAt: iso(T - 30_000) });
    expect(eta()).toHaveTextContent("Waiting for your technician's location…");
    expect(screen.queryByTestId("journey-call")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(40_000));
    expect(screen.getByTestId("journey-call")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(300_000));
    expect(eta()).toHaveTextContent("Location not available right now");

    await show({ initial: loc(null), journeyStartedAt: iso(T - 400_000), phone: null });
    expect(screen.getAllByTestId("journey-live")[1]).toHaveTextContent("Location not available right now");
    expect(screen.getAllByTestId("journey-call")).toHaveLength(1); // only the first card's
  });

  it("no home pin: 'on the way' without an ETA", async () => {
    answer = () => Response.json(loc(SOUTH_2KM));
    await show({ home: null });
    expect(eta()).toHaveTextContent("Your technician is on the way");
  });

  it("the status moves on: the page refreshes (it remounts the card for the new status)", async () => {
    answer = () => Response.json(loc(25.4176, { status: "arrived" }));
    await show();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("journey-arrived")).toHaveTextContent("Your technician has arrived — share code 4821");
  });

  it("arrived: the banner with the code (or without one); polling goes on", async () => {
    answer = () => Response.json(loc(HOME.lat, { status: "arrived" }));
    await show({ initial: loc(HOME.lat, { status: "arrived" }), startCode: null });
    expect(screen.getByTestId("journey-arrived")).toHaveTextContent(/^Your technician has arrived$/);
    expect(refresh).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(locationCalls()).toBe(2);
  });

  it("the job started (or the booking is gone): refresh; the card goes", async () => {
    answer = () => Response.json(loc(null, { status: "inspecting" }));
    await show();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("journey-live")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(locationCalls()).toBe(1);

    answer = () => new Response(null, { status: 404 });
    await show();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("leaving the page stops polling and the clock", async () => {
    answer = () => Response.json(loc(SOUTH_2KM));
    const { unmount } = await show();
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(locationCalls()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("JourneyLive map and route (P5-T06)", () => {
  const WIRE = {
    path: [
      [SOUTH_2KM, HOME.lng],
      [SOUTH_2KM, HOME.lng + 0.005],
      [HOME.lat, HOME.lng + 0.005],
      [HOME.lat, HOME.lng],
    ],
    steps: [],
    distanceM: 3000,
    durationS: 600,
    fetchedAt: iso(T),
  };

  it("on the way with a pin: the map with home and the bike; the route comes every 60 s and drives the ETA", async () => {
    answer = () => Response.json(loc(SOUTH_2KM));
    routeAnswer = () => Response.json({ status: "on_the_way", route: WIRE });
    await show();
    expect(routeCalls()).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/b1/route", expect.objectContaining({ cache: "no-store" }));
    expect(screen.getByTestId("fake-tracking-map")).toBeInTheDocument();
    expect(map.props).toMatchObject({
      home: HOME,
      vehicle: { at: { lat: SOUTH_2KM, lng: HOME.lng }, heading: 0 },
      route: [{ lat: SOUTH_2KM, lng: HOME.lng }, { lat: SOUTH_2KM, lng: HOME.lng + 0.005 }, { lat: HOME.lat, lng: HOME.lng + 0.005 }, HOME],
      t,
    });
    expect(eta()).toHaveTextContent("~11 min · 3 km"); // the road (~3 km), not the straight line × 1.4

    // A failed or "gone" read keeps the route (the location poll handles the rest); another status too.
    routeAnswer = () => new Response(null, { status: 500 });
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    routeAnswer = () => new Response(null, { status: 404 });
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    routeAnswer = () => Response.json({ status: "arrived", route: null });
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(routeCalls()).toBe(4);
    expect(map.props!.route).toHaveLength(4);

    // Hidden: no route reads (the location poll pauses too).
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(routeCalls()).toBe(4);
  });

  it("the bike only while the point is fresh or stale, not once lost or before the first point", async () => {
    answer = () => Response.json(loc(null));
    await show({ initial: loc(null) });
    expect(map.props!.vehicle).toBeNull();
    expect(map.props!.route).toBeNull();

    answer = () => Response.json(loc(SOUTH_2KM, { updated: T - 90_000 }));
    await show({ initial: loc(SOUTH_2KM, { updated: T - 90_000 }) });
    expect(map.props!.vehicle).toMatchObject({ at: { lat: SOUTH_2KM } }); // stale: still shown
    answer = () => Response.json(loc(SOUTH_2KM, { updated: T - 400_000 }));
    await show({ initial: loc(SOUTH_2KM, { updated: T - 400_000 }) });
    expect(map.props!.vehicle).toBeNull(); // lost
  });

  it("no map without a pin or once arrived; no route reads then", async () => {
    answer = () => Response.json(loc(SOUTH_2KM));
    await show({ home: null });
    expect(screen.queryByTestId("fake-tracking-map")).toBeNull();
    answer = () => Response.json(loc(HOME.lat, { status: "arrived" }));
    await show({ initial: loc(HOME.lat, { status: "arrived" }) });
    expect(screen.queryByTestId("fake-tracking-map")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(routeCalls()).toBe(0);
  });
});
