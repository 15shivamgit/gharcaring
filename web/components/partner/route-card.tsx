"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { CornerUpRight, ExternalLink, LocateFixed, MapPin, Route as RouteIcon } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatDistance } from "@/lib/utils/geo";
import { useColorMode } from "@/lib/hooks/use-color-mode";
import { currentFix, subscribeFix } from "@/lib/partner/journey-state";
import { fetchJourneyRoute, routeFromWire, routeProgress, straightM, type RouteWire } from "@/lib/tracking/route";
import type { LatLng } from "@/lib/maps/provider";
import type { MapCamera, MapFit } from "@/components/map/map-view";
import { Button, buttonVariants } from "@/components/ui/button";

/*
 * The technician's in-app route (P5-T04, 07 §5), on the job detail while on the way: our map with
 * the route line, the home pin and their own position, "2.3 km left" and the next turn — the text
 * works without the map too. Google Maps is the secondary choice, behind a note that live tracking
 * pauses while it is open. Own position comes from the Live location card's GPS watch.
 */

const MapView = dynamic(() => import("@/components/map/map-view"), { ssr: false });
const OLA_BROWSER_KEY = process.env.NEXT_PUBLIC_OLA_MAPS_API_KEY ?? "";

/** Ask the server for the route this often while visible (it decides when to call Directions). */
const POLL_MS = 60_000;
/** Off the route: ask again at once, but not more than this often. */
const RETRY_MS = 60_000;
const ME_ZOOM = 16;

function cornersOf(points: LatLng[]): [LatLng, LatLng] {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return [
    { lat: Math.min(...lats), lng: Math.min(...lngs) },
    { lat: Math.max(...lats), lng: Math.max(...lngs) },
  ];
}

export function RouteCard({ bookingId, home, navigateHref, locale, t }: { bookingId: string; home: LatLng; navigateHref: string; locale: Locale; t: Messages["partner"]["route"] }) {
  const router = useRouter();
  const mode = useColorMode();
  const fix = useSyncExternalStore(subscribeFix, currentFix, () => null);
  const [wire, setWire] = useState<RouteWire | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [mapState, setMapState] = useState<"loading" | "ready" | "failed">(OLA_BROWSER_KEY ? "loading" : "failed");
  const [fit, setFit] = useState<MapFit | null>(null);
  const [goTo, setGoTo] = useState<MapCamera | null>(null);
  const [confirm, setConfirm] = useState(false);
  const lastAsk = useRef(0);
  const fitted = useRef(false);

  const route = useMemo(() => routeFromWire(wire), [wire]);
  const me = useMemo(() => (fix ? { lat: fix.lat, lng: fix.lng } : null), [fix]);
  const markers = useMemo(() => ({ home, me }), [home, me]);
  const progress = route && me ? routeProgress(route, me) : null;
  const offRoute = progress?.offRoute ?? false;

  const ask = useEffectEvent(async () => {
    lastAsk.current = Date.now();
    const answer = await fetchJourneyRoute(bookingId);
    // Signed out, not theirs any more, or the trip is over: the refreshed page shows what's next.
    if (answer === "gone" || (answer && answer.status !== "on_the_way")) return router.refresh();
    if (!answer) return; // try again on the next round
    setLoaded(true);
    setWire(answer.route);
    const path = routeFromWire(answer.route)?.path;
    if (path && !fitted.current) {
      fitted.current = true;
      const start = currentFix();
      setFit({ corners: cornersOf(start ? [...path, start] : path) });
    }
  });

  useEffect(() => {
    const first = setTimeout(() => void ask(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void ask();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (offRoute && Date.now() - lastAsk.current >= RETRY_MS) void ask();
  }, [offRoute, fix]);

  // The main line is large only when it is the distance left; the second line has an icon only
  // when it is the next turn (or the destination).
  let main: string;
  let big = false;
  let second: string | null = null;
  let icon: "turn" | "arrive" | null = null;
  if (!loaded) main = t.loading;
  else if (route && progress && !progress.offRoute) {
    main = fmt(t.left, { distance: formatDistance(progress.remainingM, locale) });
    big = true;
    const next = progress.next!;
    const distance = formatDistance(next.inM, locale);
    icon = next.turn === "arrive" ? "arrive" : "turn";
    second = next.turn === "arrive" ? fmt(t.arriveIn, { distance }) : fmt(t.nextTurn, { distance, turn: t.turns[next.turn] });
  } else if (route && !me) {
    main = fmt(t.left, { distance: formatDistance(wire!.distanceM, locale) });
    big = true;
    second = t.waitingFix;
  } else {
    main = route ? t.offRoute : t.noRoute;
    if (me) second = fmt(t.straight, { distance: formatDistance(straightM(me, home), locale) });
  }
  const NextIcon = icon === "arrive" ? MapPin : CornerUpRight;

  return (
    <section aria-labelledby="route-card-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="route-card">
      <h2 id="route-card-title" className="flex items-center gap-2 font-semibold">
        <RouteIcon aria-hidden="true" className="size-5 text-navy-700" />
        {t.title}
      </h2>
      <div aria-live="polite" className="space-y-0.5" data-testid="route-text">
        <p className={big ? "text-lg font-bold" : "font-medium"} data-testid="route-main">
          {main}
        </p>
        {second ? (
          <p className="flex items-center gap-1.5 text-sm font-medium" data-testid="route-next">
            {icon ? <NextIcon aria-hidden="true" className="size-4 shrink-0 text-navy-700" /> : null}
            {second}
          </p>
        ) : null}
      </div>

      {mapState !== "failed" ? (
        <div className="relative h-[55vh] min-h-64 overflow-hidden rounded-md border border-border bg-navy-50" data-testid="route-map">
          {mode ? (
            <MapView
              apiKey={OLA_BROWSER_KEY}
              mode={mode}
              start={{ centre: home, zoom: 14 }}
              goTo={goTo}
              label={t.mapLabel}
              onMoveEnd={() => undefined}
              onReady={() => setMapState("ready")}
              onFail={() => setMapState("failed")}
              route={route?.path ?? null}
              markers={markers}
              fit={fit}
            />
          ) : null}
          {mapState === "loading" ? <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-muted">{t.mapLoading}</p> : null}
          {mapState === "ready" && me ? (
            <Button type="button" variant="outline" size="sm" className="absolute right-3 bottom-3 shadow-md" onClick={() => setGoTo({ centre: me, zoom: ME_ZOOM })} data-testid="route-show-me">
              <LocateFixed aria-hidden="true" />
              {t.showMe}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-ink-muted" data-testid="route-map-unavailable">
          {t.mapUnavailable}
        </p>
      )}

      {confirm ? (
        <div className="space-y-3 rounded-md border border-orange-700 bg-amber-100 p-3" role="alert" data-testid="google-note">
          <p className="text-sm font-medium text-amber-800">{t.googleNote}</p>
          <div className="flex flex-wrap gap-2">
            <a href={navigateHref} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "primary", size: "sm" })} onClick={() => setConfirm(false)} data-testid="navigate">
              <ExternalLink aria-hidden="true" />
              {t.googleGo}
            </a>
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirm(false)}>
              {t.stay}
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" block onClick={() => setConfirm(true)} data-testid="open-google">
          <ExternalLink aria-hidden="true" />
          {t.google}
        </Button>
      )}
    </section>
  );
}
