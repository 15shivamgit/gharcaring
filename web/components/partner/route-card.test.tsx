import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { publishFix } from "@/lib/partner/journey-state";
import type { RouteWire } from "@/lib/tracking/route";
import type { MapViewProps } from "@/components/map/map-view";

// P5-T04 (07 §5): the technician's Route card — the route from the server, distance left and the
// next turn (with or without the map), fitting the map once, Show me, and Google Maps behind a note.

const h = vi.hoisted(() => ({ mapProps: null as MapViewProps | null, fetchJourneyRoute: vi.fn(), refresh: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: h.refresh }));

vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>) => {
    void loader();
    return function FakeMap(props: MapViewProps) {
      h.mapProps = props;
      return <div data-testid="fake-map" />;
    };
  },
}));
vi.mock("@/components/map/map-view", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/tracking/route", async (actual) => ({ ...(await actual<typeof import("@/lib/tracking/route")>()), fetchJourneyRoute: h.fetchJourneyRoute }));

const t = en.partner.route;
const KM = 1 / 111.195;
const START = { lat: 25.43, lng: 86.11 };
const CORNER = { lat: START.lat - KM, lng: START.lng };
const lngKm = 1 / (111.195 * Math.cos((CORNER.lat * Math.PI) / 180));
const HOME = { lat: CORNER.lat, lng: CORNER.lng + 0.5 * lngKm };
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
const onTheWay = (route: RouteWire | null = WIRE) => ({ status: "on_the_way", route });

/** `null` = the key isn't set at all. */
async function load(key: string | null = "pubkey") {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_OLA_MAPS_API_KEY", key ?? "");
  if (key === null) delete process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY;
  // The card and the test must share the journey-state module the tracker writes to.
  const state = await import("@/lib/partner/journey-state");
  const { RouteCard } = await import("./route-card");
  return { RouteCard, publish: state.publishFix };
}

async function setup({ key = "pubkey" as string | null, locale = "en" as "en" | "hi" } = {}) {
  const { RouteCard, publish } = await load(key);
  const view = render(<RouteCard bookingId="b1" home={HOME} navigateHref="https://www.google.com/maps/dir/?api=1&destination=1,2" locale={locale} t={locale === "hi" ? hi.partner.route : t} />);
  const fix = (p: { lat: number; lng: number }) => act(() => publish({ ...p, heading: null, at: Date.now() }));
  return { view, fix, publish };
}

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const main = () => screen.getByTestId("route-main");
const next = () => screen.queryByTestId("route-next");

beforeEach(() => {
  vi.useFakeTimers();
  h.mapProps = null;
  h.fetchJourneyRoute.mockReset().mockResolvedValue(onTheWay());
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});

afterEach(() => {
  publishFix(null);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("RouteCard", () => {
  it("asks for the route at once; with a fix: distance left and the next turn; the map gets the route, both points and one fit", async () => {
    const { fix } = await setup();
    expect(main()).toHaveTextContent(t.loading);
    fix(START);
    await tick(0);
    expect(h.fetchJourneyRoute).toHaveBeenCalledWith("b1");
    expect(main()).toHaveTextContent("1.5 km left");
    expect(next()).toHaveTextContent(/^In 1(\.0)? km: Turn left$|^In 1000 m: Turn left$/);
    expect(h.mapProps).toMatchObject({ apiKey: "pubkey", start: { centre: HOME, zoom: 14 }, route: [START, CORNER, HOME], markers: { home: HOME, me: START } });
    expect(h.mapProps!.fit!.corners[0]).toEqual({ lat: CORNER.lat, lng: START.lng });
    const firstFit = h.mapProps!.fit;

    // Past the corner: the destination is next.
    fix({ lat: CORNER.lat, lng: CORNER.lng + 0.2 * lngKm });
    expect(next()).toHaveTextContent("Destination in 300 m");

    // A new route a minute later: no second fit.
    await tick(60_000);
    expect(h.fetchJourneyRoute).toHaveBeenCalledTimes(2);
    expect(h.mapProps!.fit).toBe(firstFit);
  });

  it("route but no fix yet: the route's length and 'waiting'; the fit is the route alone", async () => {
    await setup();
    await tick(0);
    expect(main()).toHaveTextContent("1.5 km left");
    expect(next()).toHaveTextContent(t.waitingFix);
    expect(h.mapProps!.fit!.corners).toEqual([
      { lat: CORNER.lat, lng: START.lng },
      { lat: START.lat, lng: HOME.lng },
    ]);
  });

  it("off the route: says so with the straight line and asks again at once (once a minute at most)", async () => {
    const { fix } = await setup();
    await tick(0);
    fix({ lat: START.lat, lng: START.lng - 0.7 * lngKm });
    await tick(0);
    expect(main()).toHaveTextContent(t.offRoute);
    expect(next()).toHaveTextContent(/away in a straight line$/);
    expect(h.fetchJourneyRoute).toHaveBeenCalledTimes(1); // asked less than a minute ago
    // The minute's poll is skipped while the screen is off; back on, the next off-route fix asks at once.
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await tick(60_000);
    expect(h.fetchJourneyRoute).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    fix({ lat: START.lat, lng: START.lng - 0.71 * lngKm });
    await tick(0);
    expect(h.fetchJourneyRoute).toHaveBeenCalledTimes(2);
    fix({ lat: START.lat, lng: START.lng - 0.72 * lngKm });
    await tick(0);
    expect(h.fetchJourneyRoute).toHaveBeenCalledTimes(2);
  });

  it("no route (maps off or Directions failed): the note, and the straight line once there is a fix", async () => {
    h.fetchJourneyRoute.mockResolvedValue(onTheWay(null));
    const { fix } = await setup({ locale: "hi" });
    await tick(0);
    expect(main()).toHaveTextContent(hi.partner.route.noRoute);
    expect(next()).toBeNull();
    expect(h.mapProps!.route).toBeNull();
    expect(h.mapProps!.fit).toBeNull();
    fix(START);
    expect(next()).toHaveTextContent("सीधी रेखा में");
  });

  it("polls only while visible; a failed answer keeps what it had; gone or a new status refreshes the page", async () => {
    await setup();
    await tick(0);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await tick(60_000);
    expect(h.fetchJourneyRoute).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    h.fetchJourneyRoute.mockResolvedValueOnce(null);
    await tick(60_000);
    expect(main()).toHaveTextContent("1.5 km left");
    h.fetchJourneyRoute.mockResolvedValueOnce("gone");
    await tick(60_000);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    h.fetchJourneyRoute.mockResolvedValueOnce({ status: "arrived", route: null });
    await tick(60_000);
    expect(h.refresh).toHaveBeenCalledTimes(2);
  });

  it("map ready: Show me jumps to the technician; a failed map leaves the text", async () => {
    const { fix } = await setup();
    await tick(0);
    expect(screen.getByText(t.mapLoading)).toBeInTheDocument();
    act(() => h.mapProps!.onReady());
    expect(screen.queryByTestId("route-show-me")).toBeNull();
    fix(START);
    h.mapProps!.onMoveEnd(START, true);
    fireEvent.click(screen.getByTestId("route-show-me"));
    expect(h.mapProps!.goTo).toEqual({ centre: START, zoom: 16 });
    act(() => h.mapProps!.onFail());
    expect(screen.getByTestId("route-map-unavailable")).toHaveTextContent(t.mapUnavailable);
    expect(main()).toHaveTextContent("left");
  });

  it("without a browser key (empty or not set) there is no map at all", async () => {
    for (const key of ["", null]) {
      const { view } = await setup({ key });
      expect(screen.queryByTestId("route-map")).toBeNull();
      expect(screen.getByTestId("route-map-unavailable")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("Google Maps is behind the note: open, or stay here", async () => {
    await setup();
    fireEvent.click(screen.getByTestId("open-google"));
    expect(screen.getByTestId("google-note")).toHaveTextContent(t.googleNote);
    const link = screen.getByRole("link", { name: t.googleGo });
    expect(link).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=1,2");
    expect(link).toHaveAttribute("target", "_blank");
    fireEvent.click(link);
    expect(screen.queryByTestId("google-note")).toBeNull();
    fireEvent.click(screen.getByTestId("open-google"));
    fireEvent.click(screen.getByRole("button", { name: t.stay }));
    expect(screen.getByTestId("open-google")).toBeInTheDocument();
  });

  it("renders on the server without a map or a fix", async () => {
    const { RouteCard } = await load();
    const html = renderToString(<RouteCard bookingId="b1" home={HOME} navigateHref="#" locale="en" t={t} />);
    expect(html).toContain(t.loading);
    expect(html).not.toContain("fake-map");
  });
});
