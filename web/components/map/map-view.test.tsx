import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { MapViewProps } from "./map-view";

// P4-T03 (05 §4): the MapLibre wrapper, with a fake map (no WebGL in tests).

const fake = vi.hoisted(() => {
  type Handler = (e: { originalEvent?: unknown; features?: { properties: Record<string, unknown> }[] }) => void;
  class FakeMap {
    static instances: FakeMap[] = [];
    static fail = false;
    handlers: Record<string, Handler[]> = {};
    canvas = document.createElement("canvas");
    touchZoomRotate = { disableRotation: vi.fn() };
    keyboard = { disableRotation: vi.fn() };
    jumpTo = vi.fn();
    setStyle = vi.fn();
    remove = vi.fn();
    fitBounds = vi.fn();
    sources: Record<string, { data: unknown; setData: ReturnType<typeof vi.fn> }> = {};
    layers: { id: string; paint: Record<string, unknown>; layout?: Record<string, unknown> }[] = [];
    getSource(id: string) {
      return this.sources[id];
    }
    addSource(id: string, spec: { data: unknown }) {
      this.sources[id] = { data: spec.data, setData: vi.fn() };
    }
    addLayer(layer: { id: string; paint: Record<string, unknown>; layout?: Record<string, unknown> }) {
      this.layers.push(layer);
    }
    constructor(public options: Record<string, unknown>) {
      if (FakeMap.fail) throw new Error("Failed to initialize WebGL");
      FakeMap.instances.push(this);
    }
    /** `on(event, fn)`, or `on(event, layerId, fn)` — kept as "event:layerId". */
    on(event: string, a: Handler | string, b?: Handler) {
      const [key, fn] = typeof a === "string" ? [`${event}:${a}`, b!] : [event, a];
      (this.handlers[key] ??= []).push(fn);
      return this;
    }
    fire(event: string, e: Parameters<Handler>[0] = {}) {
      for (const fn of this.handlers[event] ?? []) fn(e);
    }
    getCanvas() {
      return this.canvas;
    }
    getCenter() {
      return { lat: 25.42, lng: 86.13 };
    }
    inView = true;
    getBounds() {
      return { contains: () => this.inView };
    }
  }
  class FakeMarker {
    static instances: FakeMarker[] = [];
    at: [number, number] = [0, 0];
    map: FakeMap | null = null;
    remove = vi.fn();
    constructor(public options: { element: HTMLElement; anchor: string }) {
      FakeMarker.instances.push(this);
    }
    setLngLat(at: [number, number]) {
      this.at = at;
      return this;
    }
    getLngLat() {
      return { lng: this.at[0], lat: this.at[1] };
    }
    addTo(map: FakeMap) {
      this.map = map;
      return this;
    }
  }
  return { FakeMap, FakeMarker, setWorkerUrl: vi.fn() };
});

vi.mock("maplibre-gl", () => ({ Map: fake.FakeMap, Marker: fake.FakeMarker, getVersion: () => "6.21.0", setWorkerUrl: fake.setWorkerUrl }));

const { default: MapView, workerUrl } = await import("./map-view");

const START = { centre: { lat: 25.4182, lng: 86.1272 }, zoom: 13 };

function setup(overrides: Partial<MapViewProps> = {}) {
  const props: MapViewProps = { apiKey: "pubkey", mode: "light", start: START, goTo: null, label: "Map. Drag it.", onMoveEnd: vi.fn(), onReady: vi.fn(), onFail: vi.fn(), ...overrides };
  const view = render(<MapView {...props} />);
  return { props, view, map: fake.FakeMap.instances.at(-1)!, rerender: (more: Partial<MapViewProps>) => view.rerender(<MapView {...props} {...more} />) };
}

beforeEach(() => {
  fake.FakeMap.instances = [];
  fake.FakeMarker.instances = [];
  fake.FakeMap.fail = false;
  fake.setWorkerUrl.mockClear();
});

describe("MapView circle (P4-T05)", () => {
  const CIRCLE = { centre: START.centre, radiusKm: 15 };
  const features = (data: unknown) => (data as { features: { geometry: { coordinates: number[][][] } }[] }).features;

  it("draws the area once the style loads, in the page's navy; a new style draws it again", () => {
    document.documentElement.style.setProperty("--color-navy-700", "#0f3a6b");
    const { map, rerender } = setup({ circle: CIRCLE });
    rerender({ circle: { ...CIRCLE, radiusKm: 10 } }); // before the style: nothing to draw on yet
    expect(map.layers).toHaveLength(0);
    map.fire("style.load");
    expect(map.layers.map((l) => l.id)).toEqual(["service-area-fill", "service-area-line"]);
    expect(map.layers[0]!.paint).toEqual({ "fill-color": "#0f3a6b", "fill-opacity": 0.12 });
    const ring = features(map.sources["service-area"]!.data)[0]!.geometry.coordinates[0]!;
    expect(ring).toHaveLength(65);
    document.documentElement.style.removeProperty("--color-navy-700");

    rerender({ circle: { ...CIRCLE, radiusKm: 5 } });
    expect(map.sources["service-area"]!.setData).toHaveBeenCalledTimes(1);
    rerender({ circle: null });
    expect(features(map.sources["service-area"]!.setData.mock.calls[1]![0])).toEqual([]);

    map.sources = {};
    map.fire("style.load"); // dark mode: a new style has no sources
    expect(map.layers).toHaveLength(4);
    expect(map.layers[2]!.paint["fill-color"]).toBe("#123b69"); // no token → the fallback
  });

  it("draws nothing when no circle is asked for", () => {
    const { map } = setup();
    map.fire("style.load");
    expect(map.layers).toHaveLength(0);
  });
});

describe("MapView route, markers and fit (P5-T04)", () => {
  const HOME = { lat: 25.4182, lng: 86.1272 };
  const ME = { lat: 25.43, lng: 86.11 };
  const data = (map: InstanceType<typeof fake.FakeMap>, id: string) => map.sources[id]!.data as { features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }[] };

  it("draws the route line and both points in the page's colours; updates them in place", () => {
    document.documentElement.style.setProperty("--color-orange-500", "#f28c20");
    const { map, rerender } = setup({ route: [ME, HOME], markers: { home: HOME, me: ME } });
    map.fire("style.load");
    expect(map.layers.map((l) => l.id)).toEqual(["journey-route-line", "journey-points-dot"]);
    expect(map.layers[0]!.layout).toEqual({ "line-cap": "round", "line-join": "round" });
    expect(map.layers[1]!.paint["circle-color"]).toEqual(["match", ["get", "kind"], "me", "#123b69", "#f28c20"]);
    expect(map.layers[1]!.paint["circle-stroke-color"]).toBe("#ffffff");
    expect(data(map, "journey-route").features[0]!.geometry).toEqual({ type: "LineString", coordinates: [[86.11, 25.43], [86.1272, 25.4182]] });
    expect(data(map, "journey-points").features.map((f) => f.properties.kind)).toEqual(["home", "me"]);
    document.documentElement.style.removeProperty("--color-orange-500");

    rerender({ route: null, markers: { home: HOME, me: null } });
    const route = map.sources["journey-route"]!.setData.mock.calls[0]![0] as { features: unknown[] };
    const points = map.sources["journey-points"]!.setData.mock.calls[0]![0] as { features: { properties: { kind: string } }[] };
    expect(route.features).toEqual([]);
    expect(points.features.map((f) => f.properties.kind)).toEqual(["home"]);
    rerender({ route: [ME], markers: {} });
    expect((map.sources["journey-route"]!.setData.mock.calls[1]![0] as { features: unknown[] }).features).toEqual([]);
    expect(map.layers).toHaveLength(2);
  });

  it("fits two corners once per object, any order", () => {
    const { map, rerender } = setup({ fit: { corners: [HOME, ME] } });
    expect(map.fitBounds).toHaveBeenCalledWith(
      [
        [86.11, 25.4182],
        [86.1272, 25.43],
      ],
      { padding: 48, maxZoom: 17, duration: 0 },
    );
    rerender({ fit: null });
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("with ifHidden: the first fit always, later ones only once that point has left the view (P5-T06)", () => {
    const { map, rerender } = setup({ fit: { corners: [HOME, ME], ifHidden: ME } });
    expect(map.fitBounds).toHaveBeenCalledTimes(1); // in view, but nothing was fitted yet
    rerender({ fit: { corners: [HOME, ME], ifHidden: ME } });
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    map.inView = false;
    rerender({ fit: { corners: [HOME, ME], ifHidden: ME } });
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
  });
});

describe("MapView marks (P5-T07)", () => {
  const MARKS = [
    { id: "b1", at: { lat: 25.41, lng: 86.12 }, colour: "orange" as const },
    { id: "m1", at: { lat: 25.42, lng: 86.13 }, colour: "green" as const, ring: true },
  ];

  it("draws dots and rings, coloured from the tokens; a click picks the mark; the pointer shows they're clickable", () => {
    document.documentElement.style.setProperty("--color-blue-600", "#2563eb");
    const onMarkClick = vi.fn();
    const { map, rerender } = setup({ marks: MARKS, onMarkClick });
    map.fire("style.load");
    const layer = map.layers.find((l) => l.id === "map-marks-dot")!;
    const colour = ["match", ["get", "colour"], "orange", "#f28c20", "blue", "#2563eb", "green", "#15966a", "#123b69"];
    expect(layer.paint["circle-color"]).toEqual(["case", ["==", ["get", "ring"], 1], "#ffffff", colour]);
    expect(layer.paint["circle-stroke-color"]).toEqual(["case", ["==", ["get", "ring"], 1], colour, "#ffffff"]);
    const features = (map.sources["map-marks"]!.data as { features: { properties: unknown; geometry: { coordinates: number[] } }[] }).features;
    expect(features.map((f) => f.properties)).toEqual([
      { id: "b1", colour: "orange", ring: 0 },
      { id: "m1", colour: "green", ring: 1 },
    ]);
    expect(features[0]!.geometry.coordinates).toEqual([86.12, 25.41]);
    document.documentElement.style.removeProperty("--color-blue-600");

    map.fire("click:map-marks-dot", { features: [{ properties: { id: "m1" } }] });
    map.fire("click:map-marks-dot", { features: [] });
    expect(onMarkClick).toHaveBeenCalledExactlyOnceWith("m1");
    map.fire("mouseenter:map-marks-dot");
    expect(map.canvas.style.cursor).toBe("pointer");
    map.fire("mouseleave:map-marks-dot");
    expect(map.canvas.style.cursor).toBe("");

    rerender({ marks: [], onMarkClick });
    expect((map.sources["map-marks"]!.setData.mock.calls[0]![0] as { features: unknown[] }).features).toEqual([]);
  });

  it("a click without a handler does nothing", () => {
    const { map } = setup({ marks: MARKS });
    map.fire("click:map-marks-dot", { features: [{ properties: { id: "b1" } }] });
  });
});

describe("MapView bike marker (P5-T06)", () => {
  const A = { lat: 25.4, lng: 86.1 };
  const B = { lat: 25.5, lng: 86.3 };
  let frames: Map<number, FrameRequestCallback>;
  let clock = 0;

  beforeEach(() => {
    frames = new Map();
    let next = 0;
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
      frames.set(++next, fn);
      return next;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    return () => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    };
  });

  /** Runs the waiting frame at `t`. */
  function frameAt(t: number) {
    const [id, fn] = [...frames.entries()][0]!;
    frames.delete(id);
    fn(t);
  }

  it("placed at the first point, then glides to each new one over ~2 s; the arrow turns the short way", () => {
    clock = 1000;
    const { rerender, map } = setup({ vehicle: { at: A, heading: null }, vehicleLabel: "Your technician" });
    const marker = fake.FakeMarker.instances[0]!;
    expect(marker.options.anchor).toBe("center");
    expect(marker.map).toBe(map);
    expect(marker.at).toEqual([86.1, 25.4]);
    const box = marker.options.element;
    expect(box.querySelector('[role="img"]')).toHaveAttribute("aria-label", "Your technician");
    expect(box.querySelector('[data-testid="map-vehicle-arrow"]')).toHaveAttribute("hidden");
    expect(frames.size).toBe(0);

    rerender({ vehicle: { at: B, heading: 350 }, vehicleLabel: "Your technician" });
    const arrow = box.querySelector<HTMLElement>('[data-testid="map-vehicle-arrow"]')!;
    expect(arrow).not.toHaveAttribute("hidden");
    expect(arrow.style.transform).toBe("rotate(-10deg)");
    frameAt(2000); // halfway: most of the way there
    expect(marker.at[1]).toBeCloseTo(25.4 + 0.1 * 0.875, 10);
    frameAt(3000);
    expect(marker.at).toEqual([86.3, 25.5]);
    expect(frames.size).toBe(0);

    rerender({ vehicle: { at: A, heading: 10 }, vehicleLabel: "Your technician" });
    expect(arrow.style.transform).toBe("rotate(10deg)");
    expect(fake.FakeMarker.instances).toHaveLength(1);
    frameAt(2000); // halfway back towards A
    expect(marker.at[1]).toBeCloseTo(25.5 - 0.1 * 0.875, 10);
    // A newer point mid-glide: the old glide stops, and the new one starts from where the marker is.
    clock = 5000;
    rerender({ vehicle: { at: B, heading: 10 }, vehicleLabel: "Your technician" });
    expect(frames.size).toBe(1);
    frameAt(5000);
    expect(marker.at[1]).toBeCloseTo(25.5 - 0.1 * 0.875, 10);
    frameAt(7000);
    expect(marker.at).toEqual([86.3, 25.5]);
  });

  it("jumps with reduced motion; goes when the point does; unmount stops the glide and removes it", () => {
    const { rerender, view } = setup({ vehicle: { at: A, heading: 90 } });
    const marker = fake.FakeMarker.instances[0]!;
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)" }));
    rerender({ vehicle: { at: B, heading: 90 } });
    expect(marker.at).toEqual([86.3, 25.5]);
    expect(frames.size).toBe(0);

    rerender({ vehicle: null });
    expect(marker.remove).toHaveBeenCalledTimes(1);
    vi.stubGlobal("matchMedia", undefined);
    rerender({ vehicle: { at: A, heading: null } });
    const second = fake.FakeMarker.instances[1]!;
    rerender({ vehicle: { at: B, heading: null } });
    expect(frames.size).toBe(1);
    view.unmount();
    expect(frames.size).toBe(0);
    expect(second.remove).toHaveBeenCalled();
  });

  it("no map (no WebGL): no marker", () => {
    fake.FakeMap.fail = true;
    setup({ vehicle: { at: A, heading: 0 } });
    expect(fake.FakeMarker.instances).toHaveLength(0);
  });
});

describe("MapView", () => {
  it("builds one map: Ola's style, the start camera, India's bounds, no rotation, our worker, the key on Ola's URLs", () => {
    const { map, view } = setup();
    expect(fake.FakeMap.instances).toHaveLength(1);
    expect(fake.setWorkerUrl).toHaveBeenCalledWith("/maplibre/worker-6.21.0.js");
    expect(map.options).toMatchObject({
      container: view.getByTestId("map-view"),
      style: "https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json",
      center: [86.1272, 25.4182],
      zoom: 13,
      maxBounds: [
        [68, 6],
        [98, 37],
      ],
      attributionControl: { compact: true },
      dragRotate: false,
      touchPitch: false,
    });
    const transform = map.options.transformRequest as (url: string) => { url: string };
    expect(transform("https://api.olamaps.io/tiles/x.pbf").url).toBe("https://api.olamaps.io/tiles/x.pbf?api_key=pubkey");
    expect(map.touchZoomRotate.disableRotation).toHaveBeenCalled();
    expect(map.keyboard.disableRotation).toHaveBeenCalled();
    expect(map.canvas).toHaveAttribute("aria-label", "Map. Drag it.");
  });

  it("ready once the style loads; an error before that means no map, after it only a tile", () => {
    const { map, props } = setup();
    map.fire("error");
    expect(props.onFail).toHaveBeenCalledTimes(1);
    map.fire("style.load");
    map.fire("style.load"); // a mode switch loads a style again
    expect(props.onReady).toHaveBeenCalledTimes(1);
    map.fire("error");
    expect(props.onFail).toHaveBeenCalledTimes(1);
  });

  it("reports where it came to rest, and whether the customer moved it", () => {
    const { map, props } = setup();
    map.fire("moveend", { originalEvent: new Event("touchend") });
    map.fire("moveend");
    expect(props.onMoveEnd).toHaveBeenNthCalledWith(1, { lat: 25.42, lng: 86.13 }, true);
    expect(props.onMoveEnd).toHaveBeenNthCalledWith(2, { lat: 25.42, lng: 86.13 }, false);
  });

  it("goTo moves the camera; a new mode swaps the style; unmount removes the map", () => {
    const { map, rerender, view } = setup();
    expect(map.jumpTo).not.toHaveBeenCalled();
    rerender({ goTo: { centre: { lat: 25.5, lng: 86.2 }, zoom: 17 } });
    expect(map.jumpTo).toHaveBeenCalledWith({ center: [86.2, 25.5], zoom: 17 });
    rerender({ mode: "light" });
    expect(map.setStyle).not.toHaveBeenCalled();
    rerender({ mode: "dark" });
    expect(map.setStyle).toHaveBeenCalledWith("https://api.olamaps.io/tiles/vector/v1/styles/default-dark-standard/style.json");
    view.unmount();
    expect(map.remove).toHaveBeenCalled();
  });

  it("no WebGL: says it failed, and later props do nothing", () => {
    fake.FakeMap.fail = true;
    const { props, rerender } = setup();
    expect(props.onFail).toHaveBeenCalledTimes(1);
    expect(fake.FakeMap.instances).toHaveLength(0);
    rerender({ goTo: { centre: { lat: 25.5, lng: 86.2 }, zoom: 17 }, mode: "dark" });
  });

  it("the worker URL carries the version", () => {
    expect(workerUrl("6.30.1")).toBe("/maplibre/worker-6.30.1.js");
    expect(workerUrl()).toBe("/maplibre/worker-6.21.0.js");
  });
});
