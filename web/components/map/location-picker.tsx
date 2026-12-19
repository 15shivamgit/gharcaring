"use client";

import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { LocateFixed, MapPin, Search } from "lucide-react";
import { track } from "@/lib/analytics/track";
import { useColorMode } from "@/lib/hooks/use-color-mode";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";
import { placeAt, searchPlaces, type PlaceSuggestion } from "@/lib/maps/client";
import {
  LOW_ACCURACY_M,
  PIN_ZOOM,
  REVERSE_DEBOUNCE_MS,
  SEARCH_DEBOUNCE_MS,
  hasDevanagari,
  pinOutcome,
  pinValue,
  searchCity,
  searchable,
  startView,
  type PinMethod,
  type PinOutcome,
} from "@/lib/maps/picker";
import type { LatLng, PlaceArea } from "@/lib/maps/provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import type { MapCamera } from "./map-view";

/** MapLibre is loaded only here, on demand (P4-T03: no other route pays for it). */
const MapView = dynamic(() => import("./map-view"), { ssr: false });

/** The browser key, restricted to our domains. Empty = no map (the picker still takes GPS). */
const OLA_BROWSER_KEY = process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ?? "";

export type PinState = { pin: LatLng; method: PinMethod; outcome: PinOutcome };

type SearchState = "idle" | "loading" | "results" | "none" | "down";
type GpsState = "idle" | "locating" | "denied" | "unavailable" | "approx" | "ok";

/**
 * Where exactly the customer is (P4-T03, 05 §4 "UX mitigations"): a map that moves under a fixed
 * centre pin, "Use my current location" first, then a search box (autocomplete in the chosen city,
 * 300 ms debounce, 3+ characters). The pin's area / PIN are only suggested to the form (`onPlace`),
 * never overwriting what was typed. Without a map (no key, no WebGL, Ola down) GPS still sets a pin
 * and the typed address is enough. The pin goes into the surrounding form as `lat` / `lng`.
 * Search text never leaves this screen except to our own `/api/maps/autocomplete`.
 */
export function LocationPicker({
  cityKey,
  initial,
  t,
  onChange,
  onPlace,
  invalid = false,
}: {
  /** The form's city choice: a key from lib/catalog/cities.ts, or "other". */
  cityKey: string;
  initial: LatLng | null;
  t: Messages["map"];
  onChange?: (state: PinState | null) => void;
  onPlace?: (place: PlaceArea) => void;
  /** The form was refused for want of a pin (P4-T04): marks the section. */
  invalid?: boolean;
}) {
  const id = useId();
  const mode = useColorMode();
  const [start] = useState(() => startView(cityKey, initial));
  const [goTo, setGoTo] = useState<MapCamera | null>(null);
  const [mapState, setMapState] = useState<"loading" | "ready" | "failed">(OLA_BROWSER_KEY ? "loading" : "failed");

  const [pin, setPin] = useState<LatLng | null>(initial);
  const [method, setMethod] = useState<PinMethod | null>(null);
  const [searched, setSearched] = useState(false);
  const [picked, setPicked] = useState(false);
  const [place, setPlace] = useState<PlaceArea | null>(null);
  const [gps, setGps] = useState<GpsState>("idle");
  const [accuracy, setAccuracy] = useState(0);

  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<{ state: SearchState; suggestions: PlaceSuggestion[] }>({ state: "idle", suggestions: [] });
  const [active, setActive] = useState(-1);
  const failedQueries = useRef(new Set<string>());
  const city = searchCity(cityKey);

  // Tell the form about the pin (and how it was set, for address_pin_set).
  const notify = useEffectEvent((state: PinState | null) => onChange?.(state));
  useEffect(() => {
    notify(pin && method ? { pin, method, outcome: pinOutcome({ searched, picked }) } : null);
  }, [pin, method, searched, picked]);

  // A new city before any pin: show that town (a pin, once set, never jumps back).
  const recentre = useEffectEvent((key: string) => {
    if (!pin) setGoTo(startView(key, null));
  });
  const shownCity = useRef(cityKey);
  useEffect(() => {
    if (cityKey === shownCity.current) return;
    shownCity.current = cityKey;
    recentre(cityKey);
  }, [cityKey]);

  // Debounced autocomplete. A failed search string is counted once (maps_lookup_failed).
  useEffect(() => {
    const q = searchable(query);
    if (!q || !city || picked) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearch((s) => ({ ...s, state: "loading" }));
      setSearched(true);
      const answer = await searchPlaces(city, q, { signal: controller.signal });
      if (!answer.ok && answer.error === "aborted") return;
      const outcome = !answer.ok ? "error" : answer.suggestions.length === 0 ? "no_results" : null;
      if (outcome && !failedQueries.current.has(q)) {
        failedQueries.current.add(q);
        track("maps_lookup_failed", { surface: "address_picker", outcome, city, query_length: q.length });
      }
      setActive(-1);
      setSearch(answer.ok ? { state: answer.suggestions.length ? "results" : "none", suggestions: answer.suggestions } : { state: "down", suggestions: [] });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, city, picked]);

  // What's at the pin: a suggestion for the form, shown under the map.
  const suggest = useEffectEvent((found: PlaceArea) => onPlace?.(found));
  useEffect(() => {
    if (!pin || !method) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const found = await placeAt(pin, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setPlace(found);
      if (found) suggest(found);
    }, REVERSE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pin, method]);

  const setPinBy = (next: LatLng, how: PinMethod) => {
    setPin(next);
    setMethod(how);
    setPlace(null);
  };

  const useMyLocation = () => {
    if (!("geolocation" in navigator)) return setGps("unavailable");
    setGps("locating");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const fix = { lat: p.coords.latitude, lng: p.coords.longitude };
        const metres = Math.round(p.coords.accuracy);
        setAccuracy(metres);
        setGps(metres > LOW_ACCURACY_M ? "approx" : "ok");
        setPinBy(fix, "gps");
        setGoTo({ centre: fix, zoom: PIN_ZOOM });
      },
      (e) => setGps(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  };

  const choose = (s: PlaceSuggestion) => {
    const point = { lat: s.lat, lng: s.lng };
    setPicked(true);
    setQuery(s.title);
    setSearch({ state: "idle", suggestions: [] });
    setPinBy(point, "search");
    setGoTo({ centre: point, zoom: PIN_ZOOM });
  };

  const onType = (value: string) => {
    setQuery(value);
    setPicked(false);
    if (!searchable(value)) setSearch({ state: "idle", suggestions: [] });
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const list = search.suggestions;
    if (search.state !== "results") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      // From nothing highlighted: Down → the first, Up → the last; then round and round.
      setActive((i) => (i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length));
    } else if (e.key === "Enter" && list[active]) {
      e.preventDefault(); // pick, don't submit the address form
      choose(list[active]);
    } else if (e.key === "Escape") {
      setSearch({ state: "idle", suggestions: [] });
    }
  };

  const onMoveEnd = (centre: LatLng, byUser: boolean) => {
    if (byUser) setPinBy(centre, "drag");
  };

  const open = search.state === "results";
  const listId = `${id}-places`;
  const placeText = place ? [place.area || place.locality, place.district, place.pincode].filter(Boolean).join(", ") : "";
  const pinText = !pin ? t.pinNone : placeText ? fmt(t.pinNear, { place: placeText }) : method === "gps" ? t.pinFromGps : t.pinSet;
  const gpsText =
    gps === "denied" ? t.locationDenied
    : gps === "unavailable" ? t.locationUnavailable
    : gps === "approx" ? fmt(t.locationApprox, { m: accuracy })
    : null;
  const searchText =
    search.state === "loading" ? t.searching
    : search.state === "results" ? fmt(t.resultsCount, { n: search.suggestions.length })
    : search.state === "none" ? (hasDevanagari(query) ? `${t.noResults} ${t.tryEnglish}` : t.noResults)
    : search.state === "down" ? t.searchDown
    : null;

  return (
    <section
      aria-labelledby={`${id}-title`}
      // The form's error message says why (LOCATION_REQUIRED); the red border goes once a pin is set.
      className={cn("space-y-3 rounded-(--radius-lg) border bg-surface p-4", invalid && !pin ? "border-2 border-red-600" : "border-border")}
      data-invalid={invalid && !pin ? "" : undefined}
      data-testid="location-picker"
    >
      <div>
        <h2 id={`${id}-title`} className="font-semibold text-ink">
          {t.pickerTitle}
        </h2>
        <p className="text-sm text-ink-muted">{t.pickerHelp}</p>
      </div>

      <Button variant="outline" block onClick={useMyLocation} disabled={gps === "locating"} data-testid="use-location">
        <LocateFixed aria-hidden="true" />
        {gps === "locating" ? t.locating : t.useLocation}
      </Button>
      {gpsText ? (
        <p role="status" className={cn("text-sm", gps === "approx" ? "text-ink-muted" : "text-red-600")} data-testid="gps-note">
          {gpsText}
        </p>
      ) : null}

      {mapState !== "failed" && city ? (
        <div className="relative space-y-1.5">
          <label htmlFor={`${id}-search`} className="block text-sm font-semibold text-ink">
            {t.searchLabel}
          </label>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-ink-muted" />
            <input
              id={`${id}-search`}
              type="search"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
              autoComplete="off"
              enterKeyHint="search"
              maxLength={80}
              value={query}
              placeholder={t.searchPlaceholder}
              onChange={(e) => onType(e.target.value)}
              onKeyDown={onKey}
              className="h-12 w-full rounded-[10px] border-2 border-border bg-surface pr-3 pl-10 text-lg text-ink outline-none focus:border-navy-700"
              data-testid="place-search"
            />
          </div>
          <ul
            id={listId}
            role="listbox"
            aria-label={t.searchLabel}
            hidden={!open}
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-[10px] border border-border bg-surface shadow-lg"
          >
            {search.suggestions.map((s, i) => (
              // Keyboard: arrows + Enter in the search box (aria-activedescendant); touch / mouse: tap.
              <li
                key={s.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onClick={() => choose(s)}
                onMouseEnter={() => setActive(i)}
                className={cn("cursor-pointer border-b border-border px-3 py-2.5 last:border-b-0", i === active && "bg-navy-50")}
                data-testid="place-option"
              >
                <span className="block font-medium text-ink">{s.title}</span>
                {s.subtitle ? <span className="block truncate text-sm text-ink-muted">{s.subtitle}</span> : null}
              </li>
            ))}
          </ul>
          <p role="status" className="min-h-5 text-sm text-ink-muted" data-testid="search-note">
            {searchText}
          </p>
        </div>
      ) : mapState !== "failed" ? (
        <p className="text-sm text-ink-muted">{t.searchOtherCity}</p>
      ) : null}

      <div className="relative h-64 overflow-hidden rounded-md border border-border bg-navy-50" data-testid="map-box">
        {mapState === "failed" ? (
          <p className="grid size-full place-items-center p-4 text-center text-sm text-ink-muted" data-testid="map-unavailable">
            {t.mapUnavailable}
          </p>
        ) : mode ? (
          <>
            <MapView
              apiKey={OLA_BROWSER_KEY}
              mode={mode}
              start={start}
              goTo={goTo}
              label={t.mapLabel}
              onMoveEnd={onMoveEnd}
              onReady={() => setMapState("ready")}
              onFail={() => setMapState("failed")}
            />
            {mapState === "loading" ? (
              <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-muted">{t.mapLoading}</p>
            ) : (
              // The fixed centre pin: its tip marks the map's centre.
              <MapPin
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 size-10 -translate-x-1/2 -translate-y-full fill-red-600 text-on-strong drop-shadow"
                data-testid="centre-pin"
              />
            )}
          </>
        ) : null}
      </div>

      <p role="status" className={cn("text-sm", pin ? "font-medium text-green-700" : "text-ink-muted")} data-testid="pin-status">
        {pinText}
      </p>
      {pin ? (
        <>
          <input type="hidden" name="lat" value={pinValue(pin.lat)} />
          <input type="hidden" name="lng" value={pinValue(pin.lng)} />
        </>
      ) : mapState === "failed" ? (
        // No map and no pin: the address may be saved without one (P4-T04, 05 §4 mitigation 8).
        <input type="hidden" name="pinUnavailable" value="1" />
      ) : null}
    </section>
  );
}
