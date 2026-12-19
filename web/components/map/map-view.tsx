"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bike } from "lucide-react";
import { Map as MapLibre, Marker, getVersion, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type LayerSpecification } from "maplibre-gl";
import { INDIA_BOX, circleRing } from "@/lib/maps/geo";
import { GLIDE_MS, glideAt, turnTo } from "@/lib/tracking/glide";
import { olaStyleUrl, olaTransformRequest } from "@/lib/maps/style";
import type { LatLng, MapMode } from "@/lib/maps/provider";

/*
 * The interactive map (P4-T03, 05 §4): MapLibre with Ola's vector style. Heavy (~300 KB gzip plus a
 * worker), so it is only ever loaded with `next/dynamic` (`ssr: false`) — from the location picker
 * the admin area form (P4-T05, which draws the area's circle), the technician's Route card (P5-T04)
 * and the customer's live map (P5-T06, the gliding bike) — never imported by a page. The parent gives it a fixed-height box, so nothing moves when it loads.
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
/** Many clickable marks (the admin live map, P5-T07). */
export const MARKS_SOURCE = "map-marks";

export type MapMarkers = { home?: LatLng | null; me?: LatLng | null };
/**
 * Fit these two corners into view; each new object fits once. With `ifHidden`, only the map's first
 * fit is sure: later ones happen only when that point has left the view (07 §4: don't fight the
 * customer's zoom).
 */
export type MapFit = { corners: [LatLng, LatLng]; ifHidden?: LatLng };
/** The technician's bike (customer map, P5-T06): glides to each new point; the arrow shows `heading`. */
export type MapVehicle = { at: LatLng; heading: number | null };
export type MapColour = "navy" | "orange" | "blue" | "green";
/** A clickable mark: a filled dot, or a ring (hollow, coloured edge). */
export type MapMark = { id: string; at: LatLng; colour: MapColour; ring?: boolean };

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
  vehicle?: MapVehicle | null;
  /** Read by screen readers on the bike marker. */
  vehicleLabel?: string;
  marks?: MapMark[];
  /** A mark was clicked (its id). */
  onMarkClick?: (id: string) => void;
};

type GeoJson = Parameters<GeoJSONSource["setData"]>[0];
type Colours = Record<MapColour, string> & { surface: string };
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

function marksData(marks: MapMark[]): GeoJson {
  return {
    type: "FeatureCollection",
    features: marks.map((m) => ({ type: "Feature", properties: { id: m.id, colour: m.colour, ring: m.ring ? 1 : 0 }, geometry: { type: "Point", coordinates: [m.at.lng, m.at.lat] } })),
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
  return {
    navy: token("--color-navy-700", "#123b69"),
    orange: token("--color-orange-500", "#f28c20"),
    blue: token("--color-blue-600", "#2563eb"),
    green: token("--color-green-600", "#15966a"),
    surface: token("--color-surface", "#ffffff"),
  };
}

/** Where our copy of MapLibre's worker is served (written at build / dev start). */
export function workerUrl(version: string = getVersion()): string {
  return `/maplibre/worker-${version}.js`;
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export default function MapView({ apiKey, mode, start, goTo, label, onMoveEnd, onReady, onFail, circle, route, markers, fit, vehicle, vehicleLabel, marks, onMarkClick }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const shownMode = useRef<MapMode>(mode);
  const styleReady = useRef(false);
  const fitted = useRef(false);
  // The bike marker: MapLibre moves this element; React fills it through a portal.
  const [vehicleBox] = useState(() => document.createElement("div"));
  const arrow = useRef<HTMLSpanElement>(null);
  const marker = useRef<Marker | null>(null);
  const turned = useRef(0);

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
    if (marks !== undefined) {
      list.push({
        id: MARKS_SOURCE,
        data: marksData(marks),
        layers: (c) => {
          const colour: ExpressionSpecification = ["match", ["get", "colour"], "orange", c.orange, "blue", c.blue, "green", c.green, c.navy];
          const ring: ExpressionSpecification = ["==", ["get", "ring"], 1];
          return [
            {
              id: `${MARKS_SOURCE}-dot`,
              type: "circle",
              source: MARKS_SOURCE,
              paint: {
                "circle-radius": 7,
                "circle-color": ["case", ring, c.surface, colour],
                "circle-stroke-width": ["case", ring, 4, 2],
                "circle-stroke-color": ["case", ring, colour, c.surface],
              },
            },
          ];
        },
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
  const picked = useEffectEvent((id: string) => onMarkClick?.(id));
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
    // Marks (if any): a click picks one; the pointer says they can be clicked.
    m.on("click", `${MARKS_SOURCE}-dot`, (e) => {
      const id = e.features?.[0]?.properties?.id;
      if (typeof id === "string") picked(id);
    });
    m.on("mouseenter", `${MARKS_SOURCE}-dot`, () => {
      m.getCanvas().style.cursor = "pointer";
    });
    m.on("mouseleave", `${MARKS_SOURCE}-dot`, () => {
      m.getCanvas().style.cursor = "";
    });
    m.on("moveend", (e) => {
      const c = m.getCenter();
      moved({ lat: c.lat, lng: c.lng }, Boolean(e.originalEvent));
    });
    map.current = m;
    return () => {
      marker.current?.remove();
      marker.current = null;
      m.remove();
      map.current = null;
    };
  }, []); // built once; later changes go through the effects below

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!vehicle) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (vehicle.heading !== null && arrow.current) {
      turned.current = turnTo(turned.current, vehicle.heading);
      arrow.current.style.transform = `rotate(${turned.current}deg)`;
    }
    const to = vehicle.at;
    if (!marker.current) {
      marker.current = new Marker({ element: vehicleBox, anchor: "center" }).setLngLat([to.lng, to.lat]).addTo(m);
      return;
    }
    const placed = marker.current;
    if (reducedMotion()) {
      placed.setLngLat([to.lng, to.lat]);
      return;
    }
    // Glide from where the marker is now (mid-glide too) to the new point; a newer point or unmount cancels it.
    const now = placed.getLngLat();
    const from = { lat: now.lat, lng: now.lng };
    const began = performance.now();
    let frame = 0;
    const step = (t: number) => {
      const p = glideAt(from, to, t - began);
      placed.setLngLat([p.lng, p.lat]);
      if (t - began < GLIDE_MS) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [vehicle, vehicleBox]);

  useEffect(() => {
    if (goTo) map.current?.jumpTo({ center: [goTo.centre.lng, goTo.centre.lat], zoom: goTo.zoom });
  }, [goTo]);

  useEffect(() => {
    if (map.current && styleReady.current) draw(map.current);
  }, [circle, route, markers, marks]);

  useEffect(() => {
    const m = map.current;
    if (!fit || !m) return;
    if (fit.ifHidden && fitted.current && m.getBounds().contains([fit.ifHidden.lng, fit.ifHidden.lat])) return;
    fitted.current = true;
    const [a, b] = fit.corners;
    m.fitBounds(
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

  return (
    <>
      <div ref={box} className="size-full" data-testid="map-view" />
      {vehicle !== undefined
        ? createPortal(
            <div role="img" aria-label={vehicleLabel} className="relative grid size-11 place-items-center" data-testid="map-vehicle">
              {/* The heading arrow turns around the bike; MapLibre's own rotation stays off (the map never turns). */}
              <span ref={arrow} hidden={vehicle?.heading == null} className="absolute inset-0 transition-transform duration-700 motion-reduce:transition-none" data-testid="map-vehicle-arrow">
                <span className="absolute -top-1 left-1/2 -translate-x-1/2 border-x-[6px] border-b-[9px] border-x-transparent border-b-navy-700" />
              </span>
              <span className="grid size-9 place-items-center rounded-full border-[3px] border-surface bg-navy-700 text-on-strong shadow-md">
                <Bike aria-hidden="true" className="size-5" />
              </span>
            </div>,
            vehicleBox,
          )
        : null}
    </>
  );
}
