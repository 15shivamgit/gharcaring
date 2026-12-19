import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { MapViewProps } from "./map-view";

// P4-T03 (05 §4): the MapLibre wrapper, with a fake map (no WebGL in tests).

const fake = vi.hoisted(() => {
  type Handler = (e: { originalEvent?: unknown }) => void;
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
    constructor(public options: Record<string, unknown>) {
      if (FakeMap.fail) throw new Error("Failed to initialize WebGL");
      FakeMap.instances.push(this);
    }
    on(event: string, fn: Handler) {
      (this.handlers[event] ??= []).push(fn);
      return this;
    }
    fire(event: string, e: { originalEvent?: unknown } = {}) {
      for (const fn of this.handlers[event] ?? []) fn(e);
    }
    getCanvas() {
      return this.canvas;
    }
    getCenter() {
      return { lat: 25.42, lng: 86.13 };
    }
  }
  return { FakeMap, setWorkerUrl: vi.fn() };
});

vi.mock("maplibre-gl", () => ({ Map: fake.FakeMap, getVersion: () => "6.21.0", setWorkerUrl: fake.setWorkerUrl }));

const { default: MapView, workerUrl } = await import("./map-view");

const START = { centre: { lat: 25.4182, lng: 86.1272 }, zoom: 13 };

function setup(overrides: Partial<MapViewProps> = {}) {
  const props: MapViewProps = { apiKey: "pubkey", mode: "light", start: START, goTo: null, label: "Map. Drag it.", onMoveEnd: vi.fn(), onReady: vi.fn(), onFail: vi.fn(), ...overrides };
  const view = render(<MapView {...props} />);
  return { props, view, map: fake.FakeMap.instances.at(-1)!, rerender: (more: Partial<MapViewProps>) => view.rerender(<MapView {...props} {...more} />) };
}

beforeEach(() => {
  fake.FakeMap.instances = [];
  fake.FakeMap.fail = false;
  fake.setWorkerUrl.mockClear();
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
