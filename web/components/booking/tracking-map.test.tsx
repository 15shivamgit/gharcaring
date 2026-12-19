import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { MapViewProps } from "@/components/map/map-view";

// P5-T06 (07 §4): the customer's live map box — MapView by dynamic import, the bike, the fit rule,
// and dropping out when the map can't load.

const h = vi.hoisted(() => ({ props: null as MapViewProps | null, mode: "light" as "light" | "dark" | null }));

vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>) => {
    void loader();
    return function FakeMap(props: MapViewProps) {
      h.props = props;
      return <div data-testid="fake-map" />;
    };
  },
}));
vi.mock("@/components/map/map-view", () => ({ default: () => null }));
vi.mock("@/lib/hooks/use-color-mode", () => ({ useColorMode: () => h.mode }));

const t = en.bookings.live;
const HOME = { lat: 25.4182, lng: 86.1272 };
const BIKE = { lat: 25.4002, lng: 86.1272 };

async function load(key: string | null = "pubkey") {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_OLA_MAPS_API_KEY", key ?? "");
  if (key === null) delete process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY;
  return (await import("./tracking-map")).TrackingMap;
}

afterEach(() => {
  h.props = null;
  h.mode = "light";
  vi.unstubAllEnvs();
});

describe("TrackingMap", () => {
  it("the map with the home pin, the bike and the route; fits home + bike, later only if the bike left the view", async () => {
    const TrackingMap = await load();
    const view = render(<TrackingMap home={HOME} vehicle={{ at: BIKE, heading: 45 }} route={[BIKE, HOME]} t={t} />);
    expect(screen.getByTestId("tracking-map")).toHaveTextContent("Loading map…");
    expect(h.props).toMatchObject({
      apiKey: "pubkey",
      mode: "light",
      start: { centre: HOME, zoom: 14 },
      label: "Map with your home and your technician on the way",
      markers: { home: HOME },
      route: [BIKE, HOME],
      vehicle: { at: BIKE, heading: 45 },
      vehicleLabel: "Your technician",
      fit: { corners: [HOME, BIKE], ifHidden: BIKE },
    });
    h.props!.onMoveEnd(HOME, true);

    // The same numbers in a fresh object (a new poll): the same bike and fit, so no re-fit, no new glide.
    const { vehicle, fit } = h.props!;
    view.rerender(<TrackingMap home={HOME} vehicle={{ at: { ...BIKE }, heading: 45 }} route={[BIKE, HOME]} t={t} />);
    expect(h.props!.vehicle).toBe(vehicle);
    expect(h.props!.fit).toBe(fit);
    view.rerender(<TrackingMap home={HOME} vehicle={{ at: { lat: 25.41, lng: BIKE.lng }, heading: null }} route={null} t={t} />);
    expect(h.props!.vehicle).toEqual({ at: { lat: 25.41, lng: BIKE.lng }, heading: null });
    view.rerender(<TrackingMap home={HOME} vehicle={null} route={null} t={t} />);
    expect(h.props!.vehicle).toBeNull();
    expect(h.props!.fit).toBeNull();

    act(() => h.props!.onReady());
    expect(screen.getByTestId("tracking-map")).not.toHaveTextContent("Loading map…");
    act(() => h.props!.onFail());
    expect(screen.queryByTestId("tracking-map")).toBeNull();
  });

  it("before the colour mode is known: the box without the map", async () => {
    h.mode = null;
    const TrackingMap = await load();
    render(<TrackingMap home={HOME} vehicle={null} route={null} t={t} />);
    expect(screen.getByTestId("tracking-map")).toBeInTheDocument();
    expect(h.props).toBeNull();
  });

  it("no browser key (empty or unset): no map at all", async () => {
    for (const key of ["", null]) {
      const TrackingMap = await load(key);
      const view = render(<TrackingMap home={HOME} vehicle={{ at: BIKE, heading: 0 }} route={null} t={t} />);
      expect(view.container).toBeEmptyDOMElement();
      view.unmount();
    }
  });
});
