"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Bike, CheckCircle2, MapPinOff, Phone } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { buttonVariants } from "@/components/ui/button";
import { telHref } from "@/lib/support/links";
import { formatDistance } from "@/lib/utils/geo";
import { useNow } from "@/lib/hooks/use-now";
import type { LatLng, Sample } from "@/lib/tracking/eta";
import type { JourneyLocation } from "@/lib/tracking/live";
import { addSample, createLocationPoller, fetchJourneyLocation, liveView, minutesAgo } from "@/lib/tracking/receiver";
import { fetchJourneyRoute, routeFromWire, type RouteWire } from "@/lib/tracking/route";
import { TrackingMap } from "@/components/booking/tracking-map";

/** Read the trip's route this often while visible (the server decides when to call Directions, 07 §4). */
const ROUTE_POLL_MS = 60_000;

type Props = {
  bookingId: string;
  /** The live location as the page read it (status, point, server time). */
  initial: JourneyLocation;
  /** The booking's home pin; null for addresses saved before the map picker. */
  home: LatLng | null;
  journeyStartedAt: string | null;
  /** E.164, only when the page may show the technician's number. */
  phone: string | null;
  startCode: string | null;
  locale: "en" | "hi";
  t: Messages["bookings"]["live"];
};

type State = { location: JourneyLocation; receivedAt: number | null; samples: readonly Sample[] };

/**
 * The customer's live tracking card on the booking detail (P5-T06, 07 §4) while the technician is
 * on the way or has arrived: the live map (with a home pin), "~12 min · 3.4 km", nearby, staleness
 * with Call, or the arrival banner with the start code. Polls the live location (~10 s, visible
 * only) — the page's only poll in these statuses — and refreshes the page when the status changes.
 * On the way it also reads the trip's route (every 60 s) for the line and the road ETA.
 */
export function JourneyLive({ bookingId, initial, home, journeyStartedAt, phone, startCode, locale, t }: Props) {
  const router = useRouter();
  const [state, setState] = useState<State>(() => ({ location: initial, receivedAt: null, samples: addSample([], initial) }));
  const [routeWire, setRouteWire] = useState<RouteWire | null>(null);
  const clientNow = useNow();
  const pageStatus = initial.status;
  const tracking = pageStatus === "on_the_way" && home !== null;

  useEffect(() => {
    const poller = createLocationPoller({
      fetchLocation: () => fetchJourneyLocation(bookingId),
      onLocation: (location, receivedAt) => {
        setState((s) => ({ location, receivedAt, samples: addSample(s.samples, location) }));
        if (location.status !== pageStatus) router.refresh();
      },
      onGone: () => router.refresh(),
      doc: document,
    });
    return poller.stop;
  }, [bookingId, pageStatus, router]);

  useEffect(() => {
    if (!tracking) return;
    // A status change or "gone" is the location poll's job; here a failed read just waits for the next round.
    const read = async () => {
      const answer = await fetchJourneyRoute(bookingId);
      if (answer && answer !== "gone" && answer.status === "on_the_way") setRouteWire(answer.route);
    };
    const first = setTimeout(() => void read(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void read();
    }, ROUTE_POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [bookingId, tracking]);

  const route = useMemo(() => routeFromWire(routeWire)?.path ?? null, [routeWire]);

  // Before the first answer in this browser (and in the server HTML), ages are as the page read them.
  const now = clientNow ?? 0;
  const view = liveView({ ...state, receivedAt: state.receivedAt ?? now, now, home, journeyStartedAt, route });

  if (view.kind === "ended") return null;
  if (view.kind === "arrived") {
    return (
      <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 font-semibold text-green-700" data-testid="journey-arrived">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        {startCode ? fmt(t.arrived, { code: startCode }) : t.arrivedNoCode}
      </p>
    );
  }

  const call =
    phone && (view.kind === "stale" || view.kind === "lost" || (view.kind === "waiting" && view.call)) ? (
      <a href={telHref(phone)} className={buttonVariants({ variant: "success", size: "sm" })} data-testid="journey-call">
        <Phone aria-hidden="true" />
        {t.call}
      </a>
    ) : null;

  return (
    <section aria-label={t.title} className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="journey-live" data-kind={view.kind}>
      {tracking && home ? (
        <TrackingMap
          home={home}
          // The bike only while the point means something (fresh or stale, not lost).
          vehicle={(view.kind === "live" || view.kind === "stale") && state.location.position ? { at: state.location.position, heading: state.location.position.heading } : null}
          route={route}
          t={t}
        />
      ) : null}
      {view.kind === "live" || view.kind === "stale" ? (
        <>
          <p className="flex items-center gap-2 text-lg font-bold" data-testid="journey-eta">
            <Bike aria-hidden="true" className="size-5 shrink-0 text-navy-700" />
            {!view.eta ? t.onTheWay : view.eta.nearby ? t.nearby : fmt(t.eta, { minutes: view.eta.minutes, distance: formatDistance(view.eta.distanceM, locale) })}
          </p>
          {view.kind === "stale" ? (
            <p className="text-sm text-ink-muted" data-testid="journey-updated">
              {fmt(t.lastUpdated, { minutes: minutesAgo(view.ageMs) })}
            </p>
          ) : null}
        </>
      ) : (
        <p className="flex items-center gap-2 font-semibold" data-testid="journey-eta">
          {view.kind === "lost" ? <MapPinOff aria-hidden="true" className="size-5 shrink-0 text-ink-muted" /> : <Bike aria-hidden="true" className="size-5 shrink-0 text-navy-700" />}
          {view.kind === "lost" ? t.lost : t.waiting}
        </p>
      )}
      {call}
    </section>
  );
}
