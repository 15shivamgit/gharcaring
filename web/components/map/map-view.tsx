"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useRef } from "react";
import { Map as MapLibre, getVersion, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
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
};

/** The circle as GeoJSON; none → an empty collection. */
function areaData(circle: MapCircle | null | undefined): Parameters<GeoJSONSource["setData"]>[0] {
  return {
    type: "FeatureCollection",
    features: circle ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [circleRing(circle.centre, circle.radiusKm)] } }] : [],
  };
}

/** The navy token of the page (MapLibre paints with plain colours, not CSS variables). */
function navy(container: HTMLElement): string {
  return getComputedStyle(container).getPropertyValue("--color-navy-700").trim() || "#123b69";
}

/** Where our copy of MapLibre's worker is served (written at build / dev start). */
export function workerUrl(version: string = getVersion()): string {
  return `/maplibre/worker-${version}.js`;
}

export default function MapView({ apiKey, mode, start, goTo, label, onMoveEnd, onReady, onFail, circle }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const shownMode = useRef<MapMode>(mode);
  const styleReady = useRef(false);

  /** Puts the circle on the map, or updates it (a new style drops sources, so it is added again). */
  const draw = useEffectEvent((m: MapLibre) => {
    if (circle === undefined) return;
    const source = m.getSource(AREA_SOURCE) as GeoJSONSource | undefined;
    if (source) return void source.setData(areaData(circle));
    const colour = navy(box.current!);
    m.addSource(AREA_SOURCE, { type: "geojson", data: areaData(circle) });
    m.addLayer({ id: `${AREA_SOURCE}-fill`, type: "fill", source: AREA_SOURCE, paint: { "fill-color": colour, "fill-opacity": 0.12 } });
    m.addLayer({ id: `${AREA_SOURCE}-line`, type: "line", source: AREA_SOURCE, paint: { "line-color": colour, "line-width": 2 } });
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
  }, [circle]);

  useEffect(() => {
    if (shownMode.current === mode) return;
    shownMode.current = mode;
    map.current?.setStyle(olaStyleUrl(mode));
  }, [mode]);

  return <div ref={box} className="size-full" data-testid="map-view" />;
}
