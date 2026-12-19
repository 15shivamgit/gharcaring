"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useRef } from "react";
import { Map as MapLibre, getVersion, setWorkerUrl, type GeoJSONSource, type LayerSpecification } from "maplibre-gl";
import { INDIA_BOX, circleRing } from "@/lib/maps/geo";
import { olaStyleUrl, olaTransformRequest } from "@/lib/maps/style";
import type { LatLng, MapMode } from "@/lib/maps/provider";

/*
 * The interactive map (P4-T03, 05 §4): MapLibre with Ola's vector style. Heavy (~300 KB gzip plus a
 * worker), so it is only ever loaded with `next/dynamic` (`ssr: false`) — from the location picker
 * and the admin area form (P4-T05, which draws the area's circle) — never imported by a page. The parent gives it a fixed-height box, so nothing moves when it loads.
 * The worker is our own copy of MapLibre's (`public/maplibre/`, scripts/maplibre-worker.mjs), so it
 * comes from our origin (CSP `worker-src 'self'`).
 */

export type MapCamera = { centre: LatLng; zoom: number };
export type MapCircle = { centre: LatLng; radiusKm: number };

/** The circle's source and layers (P4-T05). */
export const AREA_SOURCE = "service-area";
/** The technician's route line and the two points on it (P5-T04). */
export const ROUTE_SOURCE = "journey-route";
export const POINTS_SOURCE = "journey-points";

export type MapMarkers = { home?: LatLng | null; me?: LatLng | null };
/** Fit these two corners into view; each new object fits once. */
export type MapFit = { corners: [LatLng, LatLng] };

export type MapViewProps = {
  /** The public, domain-restricted Ola key (NEXT_PUBLIC_OLA_MAPS_API_KEY). */
  apiKey: string;
  mode: MapMode;
  start: MapCamera;
  /** Moves the camera; each new object moves it once. */
  goTo: MapCamera | null;
  /** Read by screen readers on the map canvas. */
  label: string;
  /** The map came to rest; `byUser` = the customer moved it (not `goTo`). */
  onMoveEnd: (centre: LatLng, byUser: boolean) => void;
  onReady: () => void;
  /** No WebGL, or the style didn't load (Ola down, key refused): the picker carries on without a map. */
  onFail: () => void;
  /** A service area to draw (admin area form); redrawn when it changes. */
  circle?: MapCircle | null;
  /** A route line to draw (the technician's Route card); redrawn when it changes. */
  route?: LatLng[] | null;
  /** The home pin (orange) and the viewer's own position (navy dot). */
  markers?: MapMarkers;
  fit?: MapFit | null;
};

type GeoJson = Parameters<GeoJSONSource["setData"]>[0];
type Colours = { navy: string; orange: string; surface: string };
type Overlay = { id: string; data: GeoJson; layers: (c: Colours) => LayerSpecification[] };

/** The circle as GeoJSON; none → an empty collection. */
function areaData(circle: MapCircle | null | undefined): GeoJson {
  return {
    type: "FeatureCollection",
    features: circle ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [circleRing(circle.centre, circle.radiusKm)] } }] : [],
  };
}

function routeData(route: LatLng[] | null): GeoJson {
  return {
    type: "FeatureCollection",
    features: route && route.length >= 2 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.map((p) => [p.lng, p.lat]) } }] : [],
  };
}

function pointsData(markers: MapMarkers): GeoJson {
  const features = (["home", "me"] as const).flatMap((kind) => {
    const p = markers[kind];
    return p ? [{ type: "Feature" as const, properties: { kind }, geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] } }] : [];
  });
  return { type: "FeatureCollection", features };
}

/** The page's colour tokens (MapLibre paints with plain colours, not CSS variables). */
function colours(container: HTMLElement): Colours {
  const style = getComputedStyle(container);
  const token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return { navy: token("--color-navy-700", "#123b69"), orange: token("--color-orange-500", "#f28c20"), surface: token("--color-surface", "#ffffff") };
}

/** Where our copy of MapLibre's worker is served (written at build / dev start). */
export function workerUrl(version: string = getVersion()): string {
  return `/maplibre/worker-${version}.js`;
}

export default function MapView({ apiKey, mode, start, goTo, label, onMoveEnd, onReady, onFail, circle, route, markers, fit }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const shownMode = useRef<MapMode>(mode);
  const styleReady = useRef(false);

  /** What this map draws on top of the style: only the overlays its props ask for. */
  const overlays = (): Overlay[] => {
    const list: Overlay[] = [];
    if (circle !== undefined) {
      list.push({
        id: AREA_SOURCE,
        data: areaData(circle),
        layers: (c) => [
          { id: `${AREA_SOURCE}-fill`, type: "fill", source: AREA_SOURCE, paint: { "fill-color": c.navy, "fill-opacity": 0.12 } },
          { id: `${AREA_SOURCE}-line`, type: "line", source: AREA_SOURCE, paint: { "line-color": c.navy, "line-width": 2 } },
        ],
      });
    }
    if (route !== undefined) {
      list.push({
        id: ROUTE_SOURCE,
        data: routeData(route),
        layers: (c) => [
          { id: `${ROUTE_SOURCE}-line`, type: "line", source: ROUTE_SOURCE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.navy, "line-width": 5, "line-opacity": 0.85 } },
        ],
      });
    }
    if (markers !== undefined) {
      list.push({
        id: POINTS_SOURCE,
        data: pointsData(markers),
        layers: (c) => [
          {
            id: `${POINTS_SOURCE}-dot`,
            type: "circle",
            source: POINTS_SOURCE,
            paint: {
              "circle-radius": ["match", ["get", "kind"], "me", 8, 9],
              "circle-color": ["match", ["get", "kind"], "me", c.navy, c.orange],
              "circle-stroke-width": 3,
              "circle-stroke-color": c.surface,
            },
          },
        ],
      });
    }
    return list;
  };

  /** Puts the overlays on the map, or updates them (a new style drops sources, so they are added again). */
  const draw = useEffectEvent((m: MapLibre) => {
    let c: Colours | null = null;
    for (const overlay of overlays()) {
      const source = m.getSource(overlay.id) as GeoJSONSource | undefined;
      if (source) {
        source.setData(overlay.data);
        continue;
      }
      c ??= colours(box.current!);
      m.addSource(overlay.id, { type: "geojson", data: overlay.data });
      for (const layer of overlay.layers(c)) m.addLayer(layer);
    }
  });

  const moved = useEffectEvent(onMoveEnd);
  const ready = useEffectEvent(onReady);
  const failed = useEffectEvent(onFail);
  const create = useEffectEvent((container: HTMLDivElement): MapLibre | null => {
    setWorkerUrl(workerUrl());
    let m: MapLibre;
    try {
      m = new MapLibre({
        container,
        style: olaStyleUrl(mode),
        center: [start.centre.lng, start.centre.lat],
        zoom: start.zoom,
        minZoom: 4,
        maxZoom: 19,
        maxBounds: [
          [INDIA_BOX.minLng, INDIA_BOX.minLat],
          [INDIA_BOX.maxLng, INDIA_BOX.maxLat],
        ],
        transformRequest: olaTransformRequest(apiKey),
        attributionControl: { compact: true },
        // A pin picker: no tilting or turning the map by accident.
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch {
      return null;
    }
    m.touchZoomRotate.disableRotation();
    m.keyboard.disableRotation();
    m.getCanvas().setAttribute("aria-label", label);
    return m;
  });

  useEffect(() => {
    const m = create(box.current!);
    if (!m) {
      failed();
      return;
    }
    let styled = false;
    m.on("style.load", () => {
      if (!styled) ready();
      styled = true;
      styleReady.current = true;
      draw(m);
    });
    // Before the style loads an error means no map at all; later ones (a tile) are not fatal.
    m.on("error", () => {
      if (!styled) failed();
    });
    m.on("moveend", (e) => {
      const c = m.getCenter();
      moved({ lat: c.lat, lng: c.lng }, Boolean(e.originalEvent));
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []); // built once; later changes go through the effects below

  useEffect(() => {
    if (goTo) map.current?.jumpTo({ center: [goTo.centre.lng, goTo.centre.lat], zoom: goTo.zoom });
  }, [goTo]);

  useEffect(() => {
    if (map.current && styleReady.current) draw(map.current);
  }, [circle, route, markers]);

  useEffect(() => {
    if (!fit) return;
    const [a, b] = fit.corners;
    map.current?.fitBounds(
      [
        [Math.min(a.lng, b.lng), Math.min(a.lat, b.lat)],
        [Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)],
      ],
      { padding: 48, maxZoom: 17, duration: 0 },
    );
  }, [fit]);

  useEffect(() => {
    if (shownMode.current === mode) return;
    shownMode.current = mode;
    map.current?.setStyle(olaStyleUrl(mode));
  }, [mode]);

  return <div ref={box} className="size-full" data-testid="map-view" />;
}
