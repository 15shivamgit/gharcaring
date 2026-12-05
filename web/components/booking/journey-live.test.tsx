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
const fetchMock = vi.fn(async (..._args: unknown[]) => answer());

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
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
    expect(fetchMock).toHaveBeenCalledTimes(2);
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
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("the job started (or the booking is gone): refresh; the card goes", async () => {
    answer = () => Response.json(loc(null, { status: "inspecting" }));
    await show();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("journey-live")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    answer = () => new Response(null, { status: 404 });
    await show();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("leaving the page stops polling and the clock", async () => {
    answer = () => Response.json(loc(SOUTH_2KM));
    const { unmount } = await show();
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
