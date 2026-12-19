import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import { journeyActive } from "@/lib/partner/journey-state";
import { JourneyTracker } from "./journey-tracker";

// P5-T03: the journey card on the partner job detail — GPS fixes go to the live location route,
// the card says what is happening, the screen is kept awake, and everything stops on unmount.
// GPS, fetch, Wake Lock and the network state are faked; the real browser run is in Playwright.

// The same router object on every render, as in Next (a new one each time would restart the effect).
const { router, refresh } = vi.hoisted(() => {
  const refresh = vi.fn();
  return { refresh, router: { refresh } };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const t = en.partner.journey;
let onFix: PositionCallback;
let onError: PositionErrorCallback;
const watchPosition = vi.fn((success: PositionCallback, error: PositionErrorCallback) => {
  onFix = success;
  onError = error;
  return 7;
});
const clearWatch = vi.fn();
let sentinel: { released: boolean; release: ReturnType<typeof vi.fn> };
const requestLock = vi.fn();
let answer: () => Promise<Response>;
const fetchMock = vi.fn((..._args: unknown[]) => answer());

const position = (lat: number) =>
  ({ coords: { latitude: lat, longitude: 86.1272, accuracy: 12, heading: 90, speed: 5 }, timestamp: Date.now() }) as unknown as GeolocationPosition;
const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
const card = () => screen.getByTestId("journey-sharing");

function setNavigator(key: string, value: unknown) {
  Object.defineProperty(navigator, key, { configurable: true, value });
}

beforeEach(() => {
  vi.useFakeTimers();
  setNavigator("geolocation", { watchPosition, clearWatch, getCurrentPosition: vi.fn() });
  setNavigator("onLine", true);
  sentinel = { released: false, release: vi.fn(async () => void (sentinel.released = true)) };
  requestLock.mockImplementation(async () => sentinel);
  setNavigator("wakeLock", { request: requestLock });
  answer = json({ saved: true, status: "on_the_way" });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** A fix, then the sender's next check (it looks every second). */
async function fixAndTick(lat = 25.41) {
  act(() => onFix(position(lat)));
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

describe("JourneyTracker", () => {
  it("sends the first fix within a second, says it is sharing, and keeps the screen on", async () => {
    render(<JourneyTracker bookingId="b1" t={t} />);
    expect(card()).toHaveTextContent(t.locating);
    expect(screen.getByTestId("journey-keep-open")).toHaveTextContent(t.keepOpen);
    expect(watchPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    expect(journeyActive()).toBe(true); // the location beacon pauses

    await fixAndTick();
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/b1/location", expect.objectContaining({ method: "POST", cache: "no-store" }));
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({ lat: 25.41, lng: 86.1272, heading: 90, speed: 5, accuracy: 12 });
    expect(card()).toHaveTextContent(t.sharing);
    expect(card()).toHaveAttribute("data-phase", "sharing");
    expect(requestLock).toHaveBeenCalledWith("screen");
  });

  it("a send that fails says it is trying again; no network counts as failed too", async () => {
    answer = json({ error: "RATE_LIMITED" }, 429);
    render(<JourneyTracker bookingId="b1" t={t} />);
    await fixAndTick();
    expect(card()).toHaveTextContent(t.retrying);
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(card()).toHaveTextContent(t.retrying);
    answer = json({ saved: true, status: "on_the_way" });
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(card()).toHaveTextContent(t.sharing);
  });

  it("the booking moved on, or the server refuses: stops and refreshes the page", async () => {
    answer = json({ saved: false, status: "inspecting" });
    render(<JourneyTracker bookingId="b1" t={t} />);
    await fixAndTick();
    expect(refresh).toHaveBeenCalledTimes(1);
    await fixAndTick(25.42);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an unreadable answer is a failure, not a stop", async () => {
    answer = async () => new Response("<html>", { status: 502 });
    render(<JourneyTracker bookingId="b1" t={t} />);
    await fixAndTick();
    expect(card()).toHaveTextContent(t.retrying);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("location blocked: says so; a fix afterwards clears it", async () => {
    render(<JourneyTracker bookingId="b1" t={t} />);
    act(() => onError({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError));
    expect(card()).toHaveTextContent(t.denied);
    act(() => onError({ code: 3, PERMISSION_DENIED: 1 } as GeolocationPositionError)); // a timeout changes nothing
    expect(card()).toHaveTextContent(t.denied);
    act(() => onFix(position(25.41)));
    expect(card()).toHaveTextContent(t.locating);
  });

  it("no internet: says so, and goes back when it returns", async () => {
    render(<JourneyTracker bookingId="b1" t={t} />);
    await fixAndTick();
    act(() => {
      setNavigator("onLine", false);
      window.dispatchEvent(new Event("offline"));
    });
    expect(card()).toHaveTextContent(t.offline);
    act(() => {
      setNavigator("onLine", true);
      window.dispatchEvent(new Event("online"));
    });
    expect(card()).toHaveTextContent(t.sharing);
  });

  it("leaving the screen: the GPS watch ends, the screen lock is let go, the beacon resumes", async () => {
    const { unmount } = render(<JourneyTracker bookingId="b1" t={t} />);
    await fixAndTick();
    await act(() => Promise.resolve());
    unmount();
    expect(clearWatch).toHaveBeenCalledWith(7);
    expect(sentinel.release).toHaveBeenCalled();
    expect(journeyActive()).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("on the server: 'finding your location', without touching the browser's APIs", () => {
    const html = renderToString(<JourneyTracker bookingId="b1" t={t} />);
    expect(html).toContain('data-phase="locating"');
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it("a browser without location: says so, nothing is watched or sent", () => {
    setNavigator("geolocation", undefined);
    // `in` must be false, not just undefined.
    delete (navigator as unknown as Record<string, unknown>).geolocation;
    render(<JourneyTracker bookingId="b1" t={t} />);
    expect(card()).toHaveTextContent(t.unsupported);
    expect(screen.queryByTestId("journey-keep-open")).toBeNull();
    expect(journeyActive()).toBe(false);
  });
});

describe("useWakeLock (through JourneyTracker)", () => {
  it("takes the lock again when the page comes back (the browser drops it when hidden)", async () => {
    render(<JourneyTracker bookingId="b1" t={t} />);
    await act(() => Promise.resolve());
    expect(requestLock).toHaveBeenCalledTimes(1);
    // Still held: nothing to do.
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(requestLock).toHaveBeenCalledTimes(1);
    sentinel.released = true; // the browser let go while hidden
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(requestLock).toHaveBeenCalledTimes(2);
  });

  it("not while hidden; a refused lock is fine; one granted after leaving is let go at once", async () => {
    setNavigator("wakeLock", { request: requestLock });
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const first = render(<JourneyTracker bookingId="b1" t={t} />);
    expect(requestLock).not.toHaveBeenCalled();
    first.unmount();
    hidden.mockRestore();

    requestLock.mockRejectedValueOnce(new DOMException("battery saver", "NotAllowedError"));
    const second = render(<JourneyTracker bookingId="b1" t={t} />);
    await act(() => Promise.resolve());
    expect(screen.getByTestId("journey-keep-open")).toBeInTheDocument();
    second.unmount();

    let grant!: (s: typeof sentinel) => void;
    requestLock.mockImplementationOnce(() => new Promise((resolve) => (grant = resolve)));
    const third = render(<JourneyTracker bookingId="b1" t={t} />);
    third.unmount();
    await act(async () => grant(sentinel));
    expect(sentinel.release).toHaveBeenCalled();
  });

  it("letting go of a lock that is already gone is fine", async () => {
    sentinel.release.mockRejectedValueOnce(new DOMException("already released", "InvalidStateError"));
    const { unmount } = render(<JourneyTracker bookingId="b1" t={t} />);
    await act(() => Promise.resolve());
    unmount();
    await act(() => Promise.resolve());
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it("no Wake Lock API: nothing breaks", () => {
    delete (navigator as unknown as Record<string, unknown>).wakeLock;
    render(<JourneyTracker bookingId="b1" t={t} />);
    expect(card()).toHaveTextContent(t.locating);
  });
});

describe("JourneyTracker and the Route card (P5-T04)", () => {
  const visible = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  };

  it("shares each fix with the Route card, and clears it when the card goes", async () => {
    const { currentFix } = await import("@/lib/partner/journey-state");
    const view = render(<JourneyTracker bookingId="b1" t={t} />);
    await fixAndTick(25.41);
    expect(currentFix()).toEqual({ lat: 25.41, lng: 86.1272, heading: 90, at: expect.any(Number) });
    act(() => onFix({ coords: { latitude: 25.42, longitude: 86.1, accuracy: 10, heading: Number.NaN, speed: null }, timestamp: Date.now() } as unknown as GeolocationPosition));
    expect(currentFix()).toMatchObject({ lat: 25.42, heading: null });
    view.unmount();
    expect(currentFix()).toBeNull();
  });

  it("back from another app with no fix for 10 s: the GPS watch starts again; sooner, or still hidden, it doesn't", async () => {
    render(<JourneyTracker bookingId="b1" t={t} />);
    await fixAndTick();
    expect(watchPosition).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    visible("visible");
    expect(watchPosition).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    visible("hidden");
    expect(watchPosition).toHaveBeenCalledTimes(1);
    visible("visible");
    expect(clearWatch).toHaveBeenCalledWith(7);
    expect(watchPosition).toHaveBeenCalledTimes(2);
    // The new watch's first fix goes out at once (the heartbeat is due).
    const before = fetchMock.mock.calls.length;
    await fixAndTick(25.43);
    expect(fetchMock.mock.calls.length).toBe(before + 1);
  });
});
