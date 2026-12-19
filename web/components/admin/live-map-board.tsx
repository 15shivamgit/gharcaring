"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, X } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatDayIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { useColorMode } from "@/lib/hooks/use-color-mode";
import { useNow } from "@/lib/hooks/use-now";
import { createVisiblePoller } from "@/lib/utils/visible-poller";
import { refreshLiveMapAction } from "@/lib/actions/admin-live-map";
import { createLocationPoller, fetchJourneyLocation, minutesAgo, serverNow } from "@/lib/tracking/receiver";
import type { JourneyLocation } from "@/lib/tracking/live";
import { LIVE_MAP_GROUPS, LIVE_MAP_POLL_MS, isTravelling, shownGroup, type LiveMapData, type LiveMapFilterStatus, type LiveMapGroup } from "@/lib/admin/live-map";
import type { LatLng } from "@/lib/maps/provider";
import type { MapCamera, MapColour, MapFit, MapMark } from "@/components/map/map-view";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";

/*
 * The admin live map (P5-T07, 07 §8): unfinished bookings (dots by status group) and online / busy
 * technicians (rings) on the map, a list beside it that works without the map, and a panel for the
 * selected booking with its live bike while travelling. Polls every 30 s while the tab is visible.
 */

const MapView = dynamic(() => import("@/components/map/map-view"), { ssr: false });
const OLA_BROWSER_KEY = process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ?? "";

const GROUP_COLOUR: Record<LiveMapGroup, MapColour> = { waiting: "orange", assigned: "navy", travelling: "blue", working: "green" };
/** The legend's swatches (token classes, the same colours as the dots). */
const GROUP_SWATCH: Record<LiveMapGroup, string> = { waiting: "bg-orange-500", assigned: "bg-navy-700", travelling: "bg-blue-600", working: "bg-green-600" };
const SELECTED_ZOOM = 15;

export type LiveMapCity = { value: string; label: string };
type Live = { location: JourneyLocation; receivedAt: number };

function cornersOf(points: LatLng[]): [LatLng, LatLng] | null {
  if (points.length === 0) return null;
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return [
    { lat: Math.min(...lats), lng: Math.min(...lngs) },
    { lat: Math.max(...lats), lng: Math.max(...lngs) },
  ];
}

const pointsOf = (data: LiveMapData): LatLng[] => [...data.bookings, ...data.technicians].map(({ lat, lng }) => ({ lat, lng }));

export function LiveMapBoard({
  initial,
  cities,
  centre,
  locale,
  t,
  status: statusLabels,
  slots,
}: {
  initial: LiveMapData;
  cities: LiveMapCity[];
  /** Where the map starts before it fits the markers (the first city in scope). */
  centre: LatLng;
  locale: Locale;
  t: Messages["admin"]["lm"];
  status: Messages["status"];
  slots: Messages["slots"];
}) {
  const router = useRouter();
  const mode = useColorMode();
  const now = useNow();
  const [data, setData] = useState(initial);
  const [city, setCity] = useState("");
  const [status, setStatus] = useState<LiveMapFilterStatus>("all");
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [mapState, setMapState] = useState<"loading" | "ready" | "failed">(OLA_BROWSER_KEY ? "loading" : "failed");
  const [goTo, setGoTo] = useState<MapCamera | null>(null);
  const [fit, setFit] = useState<MapFit | null>(() => {
    const corners = cornersOf(pointsOf(initial));
    return corners ? { corners } : null;
  });
  const fitted = useRef(fit !== null);

  // The list and markers: every 30 s while visible; a new filter polls at once (the old poll's answer is dropped).
  useEffect(() => {
    let current = true;
    const poller = createVisiblePoller({
      everyMs: LIVE_MAP_POLL_MS,
      doc: document,
      run: async () => {
        const next = await refreshLiveMapAction({ city, status }).catch(() => null);
        if (!current) return;
        if (!next) return setFailed(true);
        // Signed out or no longer allowed: the refreshed page shows login or "no access".
        if ("code" in next) return router.refresh();
        setFailed(false);
        setData(next);
        if (!fitted.current) {
          const corners = cornersOf(pointsOf(next));
          if (corners) {
            fitted.current = true;
            setFit({ corners });
          }
        }
      },
    });
    return () => {
      current = false;
      poller.stop();
    };
  }, [city, status, router]);

  const selected = data.bookings.find((b) => b.id === selectedId) ?? null;
  const following = selected && isTravelling(selected.status) ? selected.id : null;

  // The selected booking's live point (~10 s, the customer card's poller), only while travelling.
  useEffect(() => {
    if (!following) return;
    const poller = createLocationPoller({
      fetchLocation: () => fetchJourneyLocation(following),
      onLocation: (location, receivedAt) => setLive({ location, receivedAt }),
      onGone: () => setLive(null),
      doc: document,
    });
    return () => {
      poller.stop();
      setLive(null);
    };
  }, [following]);

  const marks = useMemo(
    (): MapMark[] => [
      ...data.bookings.map((b) => ({ id: b.id, at: { lat: b.lat, lng: b.lng }, colour: GROUP_COLOUR[shownGroup(b.status)] })),
      ...data.technicians.map((m) => ({ id: `tech:${m.id}`, at: { lat: m.lat, lng: m.lng }, colour: (m.kind === "job" ? "blue" : "green") as MapColour, ring: true })),
    ],
    [data],
  );
  const position = following && live?.location.position ? live.location.position : null;
  const lat = position?.lat;
  const lng = position?.lng;
  const heading = position?.heading ?? null;
  const vehicle = useMemo(() => (lat !== undefined && lng !== undefined ? { at: { lat, lng }, heading } : null), [lat, lng, heading]);

  function select(id: string) {
    const booking = data.bookings.find((b) => b.id === id);
    if (!booking) return; // a technician's ring: nothing to open
    setSelectedId(id);
    setGoTo({ centre: { lat: booking.lat, lng: booking.lng }, zoom: SELECTED_ZOOM });
  }

  const service = (b: { serviceEn: string; serviceHi: string }) => (locale === "hi" ? b.serviceHi : b.serviceEn);
  // "Live · updated …" for a travelling booking, on the server's clock (as the customer's card).
  let liveLine: string | null = null;
  if (following && live) {
    const updatedAt = live.location.updatedAt;
    if (!updatedAt) liveLine = t.liveWaiting;
    else {
      // The clock hook's time, never before the answer came (it is null until hydrated: Number(null) = 0).
      const ageMs = Math.max(0, serverNow(live.location, live.receivedAt, Math.max(Number(now), live.receivedAt)) - Date.parse(updatedAt));
      liveLine = ageMs < 60_000 ? t.liveNow : fmt(t.liveAgo, { minutes: minutesAgo(ageMs) });
    }
  }
  /** How old a technician's location was when the server answered. */
  const located = (iso: string) => {
    const ageMs = Math.max(0, Date.parse(data.serverTime) - Date.parse(iso));
    return ageMs < 60_000 ? t.locatedNow : fmt(t.locatedAgo, { minutes: minutesAgo(ageMs) });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3" role="group" aria-label={t.filters}>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t.city}</span>
          <select className="h-10 rounded-md border border-border bg-surface px-3" value={city} onChange={(e) => setCity(e.target.value)} data-testid="lm-city">
            <option value="">{t.allCities}</option>
            {cities.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t.status}</span>
          <select className="h-10 rounded-md border border-border bg-surface px-3" value={status} onChange={(e) => setStatus(e.target.value as LiveMapFilterStatus)} data-testid="lm-status">
            <option value="all">{t.statusAll}</option>
            {LIVE_MAP_GROUPS.map((g) => (
              <option key={g} value={g}>
                {t.groups[g]}
              </option>
            ))}
          </select>
        </label>
        {failed ? (
          <p role="status" className="flex items-center gap-1.5 text-sm font-medium text-amber-800" data-testid="lm-failed">
            <RefreshCw aria-hidden="true" className="size-4" />
            {t.refreshFailed}
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {mapState !== "failed" ? (
          <div className="relative h-[55vh] min-h-80 overflow-hidden rounded-(--radius-lg) border border-border bg-navy-50" data-testid="lm-map">
            {mode ? (
              <MapView
                apiKey={OLA_BROWSER_KEY}
                mode={mode}
                start={{ centre, zoom: 12 }}
                goTo={goTo}
                label={t.mapLabel}
                onMoveEnd={() => undefined}
                onReady={() => setMapState("ready")}
                onFail={() => setMapState("failed")}
                marks={marks}
                onMarkClick={select}
                fit={fit}
                vehicle={vehicle}
                vehicleLabel={t.bike}
              />
            ) : null}
            {mapState === "loading" ? <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-muted">{t.mapLoading}</p> : null}
          </div>
        ) : (
          <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-sm text-ink-muted lg:h-fit" data-testid="lm-map-unavailable">
            {t.mapUnavailable}
          </p>
        )}

        <div className="space-y-4">
          {selected ? (
            <section aria-labelledby="lm-selected-title" className="space-y-2 rounded-(--radius-lg) border-2 border-navy-700 bg-surface p-4" data-testid="lm-selected">
              <div className="flex items-start justify-between gap-2">
                <h2 id="lm-selected-title" className="font-semibold">
                  <Link href={`/${locale}/admin/bookings/${selected.id}`} className="text-navy-700 underline-offset-2 hover:underline">
                    {selected.code}
                  </Link>
                </h2>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedId(null)} aria-label={t.close}>
                  <X aria-hidden="true" />
                </Button>
              </div>
              <StatusChip status={selected.status} label={statusLabels[selected.status]} />
              <p className="text-sm">
                {service(selected)} · {selected.city}
              </p>
              <p className="text-sm text-ink-muted">
                {formatDayIST(selected.scheduledDate, locale)} · {slots[selected.timeSlot]}
              </p>
              <p className="text-sm">{selected.technician ?? t.noTechnician}</p>
              {liveLine ? (
                <p className="text-sm font-medium text-blue-600" data-testid="lm-live">
                  {liveLine}
                </p>
              ) : null}
            </section>
          ) : null}

          <section aria-labelledby="lm-bookings-title" className="space-y-2">
            <h2 id="lm-bookings-title" className="font-semibold">
              {fmt(t.bookingsTitle, { n: data.bookings.length })}
            </h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label={t.legend}>
              {LIVE_MAP_GROUPS.map((g) => (
                <li key={g} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={cn("size-3 rounded-full", GROUP_SWATCH[g])} />
                  {t.groups[g]}
                </li>
              ))}
            </ul>
            {data.unpinned > 0 ? <p className="text-xs text-ink-muted">{fmt(t.unpinned, { n: data.unpinned })}</p> : null}
            {data.bookings.length === 0 ? (
              <p className="text-sm text-ink-muted">{t.noBookings}</p>
            ) : (
              <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-(--radius-lg) border border-border bg-surface" data-testid="lm-bookings">
                {data.bookings.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => select(b.id)}
                      aria-pressed={b.id === selectedId}
                      className={cn("flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-navy-50", b.id === selectedId && "bg-navy-50")}
                      data-booking={b.code}
                    >
                      <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full", GROUP_SWATCH[shownGroup(b.status)])} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold tabular-nums">{b.code}</span>
                        <span className="block text-xs text-ink-muted">
                          {service(b)} · {formatDayIST(b.scheduledDate, locale)} · {slots[b.timeSlot]}
                        </span>
                      </span>
                      <StatusChip status={b.status} label={statusLabels[b.status]} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="lm-techs-title" className="space-y-2">
            <h2 id="lm-techs-title" className="font-semibold">
              {fmt(t.techniciansTitle, { n: data.technicians.length })}
            </h2>
            {data.technicians.length === 0 ? (
              <p className="text-sm text-ink-muted">{t.noTechnicians}</p>
            ) : (
              <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface text-sm" data-testid="lm-technicians">
                {data.technicians.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 px-3 py-2" data-technician={m.name}>
                    <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full border-[3px] bg-surface", m.kind === "job" ? "border-blue-600" : "border-green-600")} />
                    <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                    <span className="text-xs text-ink-muted">
                      {m.kind === "job" ? t.techJob : t.techOnline}
                      {` · ${located(m.locatedAt)}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
