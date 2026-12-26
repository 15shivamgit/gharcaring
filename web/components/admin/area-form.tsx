"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Loader2, MapPin } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { CITIES } from "@/lib/catalog/cities";
import { AREA_RADIUS_MAX_KM, AREA_RADIUS_MIN_KM } from "@/lib/areas/rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { useColorMode } from "@/lib/hooks/use-color-mode";
import { saveAreaAction } from "@/lib/actions/admin-areas";
import type { MapCamera } from "@/components/map/map-view";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * Service area form (P4-T05, 09 §6.4, 08 `/admin/areas/[id]`): city, centre, radius, active. The
 * map (loaded only here, like the address picker's) puts the centre where the pin sits and draws
 * the circle; the typed fields work without it. The server checks everything again.
 */

const MapView = dynamic(() => import("@/components/map/map-view"), { ssr: false });

/** The public, domain-restricted Ola key; empty → no map, the typed fields only. */
const OLA_BROWSER_KEY = process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ?? "";

export type AreaFormValues = { city: string; centerLat: string; centerLng: string; radiusKm: string; isActive: boolean };

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";

/** A zoom that fits a circle of this radius in the map box. */
export function zoomFor(radiusKm: number): number {
  return Math.min(15, Math.max(7, Math.round(13.5 - Math.log2(Math.max(radiusKm, 0.5)))));
}

const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));

export function AreaForm({
  id,
  initial,
  cities,
  locale,
  t,
  te,
}: {
  /** null = add a new area. */
  id: string | null;
  initial: AreaFormValues;
  /** The cities this staff member may use (English names). */
  cities: string[];
  locale: "en" | "hi";
  t: Messages["admin"]["ar"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const mode = useColorMode();
  const [form, setForm] = useState(initial);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [mapState, setMapState] = useState<"loading" | "ready" | "failed">(OLA_BROWSER_KEY ? "loading" : "failed");
  const [goTo, setGoTo] = useState<MapCamera | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const set = <K extends keyof AreaFormValues>(key: K, value: AreaFormValues[K]) => setForm((f) => ({ ...f, [key]: value }));
  const bad = (field: string) => Boolean(fields[field]) || undefined;

  // One object per typed value, so the map redraws only when the area changes.
  const circle = useMemo(() => {
    const [lat, lng, radiusKm] = [num(form.centerLat), num(form.centerLng), num(form.radiusKm)];
    return Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(radiusKm) && radiusKm > 0 ? { centre: { lat, lng }, radiusKm } : null;
  }, [form.centerLat, form.centerLng, form.radiusKm]);
  // The map opens on the saved centre (or the city's), and moves only when told to.
  const [start] = useState<MapCamera>(() => {
    const city = CITIES.find((c) => c.en === initial.city) ?? CITIES[0];
    const lat = num(initial.centerLat);
    const lng = num(initial.centerLng);
    return { centre: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : city.centre, zoom: zoomFor(num(initial.radiusKm) || 10) };
  });
  const cityOptions = useMemo(() => (form.city && !cities.includes(form.city) ? [form.city, ...cities] : cities), [cities, form.city]);

  /** The typed centre / radius → the map follows. */
  function follow() {
    if (circle) setGoTo({ centre: circle.centre, zoom: zoomFor(circle.radiusKm) });
  }

  function pickCity(city: string) {
    set("city", city);
    const c = CITIES.find((x) => x.en === city);
    if (!c || form.centerLat.trim() || form.centerLng.trim()) return;
    // A new area starts on the city's centre.
    setForm((f) => ({ ...f, city, centerLat: String(c.centre.lat), centerLng: String(c.centre.lng) }));
    setGoTo({ centre: c.centre, zoom: zoomFor(num(form.radiusKm) || 10) });
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await saveAreaAction(id, form);
        if (!result.ok) {
          const errors = "fields" in result && result.fields ? result.fields : {};
          setFields(errors);
          setProblem(Object.keys(errors).length ? t.checkFields : result.code in te ? te[result.code as keyof typeof te] : te.generic);
          return;
        }
        setFields({});
        router.replace(`/${locale}/admin/areas/${result.id}?saved=1`);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  const notes = [
    bad("city") && t.errCity,
    (bad("centerLat") || bad("centerLng")) && t.errCentre,
    bad("radiusKm") && t.errRadius,
  ].filter((n): n is string => Boolean(n));

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label={id ? t.save : t.create}>
      <fieldset disabled={!hydrated || pending} className="space-y-5 rounded-(--radius-lg) border border-border bg-surface p-4 xl:grid xl:grid-cols-[22rem_minmax(0,1fr)] xl:grid-rows-[auto_auto_auto_auto_1fr] xl:gap-x-6 xl:gap-y-4 xl:space-y-0">
        <label className="block space-y-1 text-sm font-medium sm:max-w-sm">
          <span>{t.city}</span>
          <select value={form.city} onChange={(e) => pickCity(e.target.value)} className={inputClass} aria-invalid={bad("city")}>
            <option value="">{t.cityPick}</option>
            {cityOptions.map((c) => (
              <option key={c} value={c}>
                {CITIES.find((x) => x.en === c)?.[locale] ?? c}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-2 xl:col-start-2 xl:row-span-5 xl:row-start-1">
          <p className="text-sm font-semibold">{t.mapTitle}</p>
          <p className="text-xs text-ink-muted">{t.mapHint}</p>
          <div className="relative h-80 overflow-hidden rounded-md border border-border bg-navy-50 xl:h-96" data-testid="area-map">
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
                  circle={circle}
                  onMoveEnd={(c, byUser) => {
                    if (!byUser) return;
                    setForm((f) => ({ ...f, centerLat: c.lat.toFixed(6), centerLng: c.lng.toFixed(6) }));
                  }}
                  onReady={() => setMapState("ready")}
                  onFail={() => setMapState("failed")}
                />
                {mapState === "loading" ? (
                  <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-muted">{t.mapLoading}</p>
                ) : (
                  <MapPin
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-1/2 size-9 -translate-x-1/2 -translate-y-full fill-red-600 text-on-strong drop-shadow"
                    data-testid="centre-pin"
                  />
                )}
              </>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap gap-4">
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.lat}</span>
            <input value={form.centerLat} onChange={(e) => set("centerLat", e.target.value)} onBlur={follow} inputMode="decimal" placeholder="25.4182" className={cn(inputClass, "block w-40 tabular-nums")} aria-invalid={bad("centerLat")} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.lng}</span>
            <input value={form.centerLng} onChange={(e) => set("centerLng", e.target.value)} onBlur={follow} inputMode="decimal" placeholder="86.1272" className={cn(inputClass, "block w-40 tabular-nums")} aria-invalid={bad("centerLng")} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.radius}</span>
            <input
              type="number"
              min={AREA_RADIUS_MIN_KM}
              max={AREA_RADIUS_MAX_KM}
              step={0.5}
              value={form.radiusKm}
              onChange={(e) => set("radiusKm", e.target.value)}
              onBlur={follow}
              className={cn(inputClass, "block w-32 tabular-nums")}
              aria-invalid={bad("radiusKm")}
            />
          </label>
        </div>
        <p className="text-xs text-ink-muted">{t.radiusHint}</p>

        <label className="flex min-h-11 items-center gap-3 self-start text-sm font-semibold">
          <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} className="size-5 accent-navy-700" />
          {t.activeLabel}
        </label>

        {/* The messages and Save sit in the card, at the foot of the left column beside the map
            (no blank cell under the fields, no extra row under the card). */}
        <div className="space-y-3 xl:col-start-1 xl:self-end">
          {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
          {notes.map((n) => (
            <FormMessage key={n} tone="error">
              {n}
            </FormMessage>
          ))}
          <Button type="submit" disabled={!hydrated || pending} aria-busy={pending}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {pending ? t.saving : id ? t.save : t.create}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
