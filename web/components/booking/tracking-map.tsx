"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useColorMode } from "@/lib/hooks/use-color-mode";
import type { LatLng } from "@/lib/maps/provider";
import type { MapFit, MapVehicle } from "@/components/map/map-view";

/*
 * The customer's live map (P5-T06, 07 §4), inside the live card while the technician is on the way:
 * the home pin, the bike gliding between points with its heading arrow, and the route line. MapView
 * loads only here (dynamic, no SSR), so the map chunk stays off every other screen. It fits the home
 * and the bike at the first point and later only when the bike has left the view. If the map can't
 * load, the box goes and the card's text carries on.
 */

const MapView = dynamic(() => import("@/components/map/map-view"), { ssr: false });
const OLA_BROWSER_KEY = process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ?? "";

export type TrackingMapText = { mapLabel: string; mapLoading: string; bike: string };

export function TrackingMap({ home, vehicle, route, t }: { home: LatLng; vehicle: MapVehicle | null; route: LatLng[] | null; t: TrackingMapText }) {
  const mode = useColorMode();
  const [state, setState] = useState<"loading" | "ready" | "failed">(OLA_BROWSER_KEY ? "loading" : "failed");

  // New objects only when the numbers change (each poll parses a fresh answer).
  const lat = vehicle?.at.lat;
  const lng = vehicle?.at.lng;
  const heading = vehicle?.heading ?? null;
  const bike = useMemo(() => (lat !== undefined && lng !== undefined ? { at: { lat, lng }, heading } : null), [lat, lng, heading]);
  const fit = useMemo((): MapFit | null => (bike ? { corners: [home, bike.at], ifHidden: bike.at } : null), [home, bike]);
  const markers = useMemo(() => ({ home }), [home]);

  if (state === "failed") return null;
  return (
    <div className="relative h-64 overflow-hidden rounded-md border border-border bg-navy-50 sm:h-80" data-testid="tracking-map">
      {mode ? (
        <MapView
          apiKey={OLA_BROWSER_KEY}
          mode={mode}
          start={{ centre: home, zoom: 14 }}
          goTo={null}
          label={t.mapLabel}
          onMoveEnd={() => undefined}
          onReady={() => setState("ready")}
          onFail={() => setState("failed")}
          route={route}
          markers={markers}
          fit={fit}
          vehicle={bike}
          vehicleLabel={t.bike}
        />
      ) : null}
      {state === "loading" ? <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-muted">{t.mapLoading}</p> : null}
    </div>
  );
}
