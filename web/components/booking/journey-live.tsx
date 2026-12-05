"use client";

import { useEffect, useState } from "react";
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
 * on the way or has arrived: "~12 min · 3.4 km", nearby, staleness with Call, or the arrival banner
 * with the start code. Polls the live location (~10 s, visible only) — the page's only poll in these
 * statuses — and refreshes the page when the status changes. The map joins with the maps layer.
 */
export function JourneyLive({ bookingId, initial, home, journeyStartedAt, phone, startCode, locale, t }: Props) {
  const router = useRouter();
  const [state, setState] = useState<State>(() => ({ location: initial, receivedAt: null, samples: addSample([], initial) }));
  const clientNow = useNow();
  const pageStatus = initial.status;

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

  // Before the first answer in this browser (and in the server HTML), ages are as the page read them.
  const now = clientNow ?? 0;
  const view = liveView({ ...state, receivedAt: state.receivedAt ?? now, now, home, journeyStartedAt });

  if (view.kind === "ended") return null;
  if (view.kind === "arrived") {
    return (
      <p role="status" className="flex items-start gap-2 rounded-[var(--radius-md)] bg-green-50 p-3 font-semibold text-green-700" data-testid="journey-arrived">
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
    <section aria-label={t.title} className="space-y-2 rounded-[var(--radius-lg)] border border-border bg-surface p-4" data-testid="journey-live" data-kind={view.kind}>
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
