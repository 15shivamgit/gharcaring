"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPinOff, RefreshCw, Smartphone, WifiOff } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { createJourneySender } from "@/lib/tracking/sender";
import { postJourneyFix } from "@/lib/tracking/post";
import { beginJourney, publishFix } from "@/lib/partner/journey-state";
import { useWakeLock } from "@/lib/hooks/use-wake-lock";
import { useHydrated } from "@/lib/hooks/use-hydrated";

type Phase = "locating" | "sharing" | "retrying" | "denied";

/** Back on the page with no fix for this long: start the GPS watch again (07 §5, P5-T04). */
const RESTART_AFTER_MS = 10_000;
const WATCH_OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 };

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * Shares the technician's live position while they travel to the job (P5-T03, 07 §2–§3, §5),
 * on the job detail while `on_the_way` / `arrived`. GPS fixes from `watchPosition` go through the
 * sender rules (lib/tracking/sender.ts) to `POST /api/bookings/[id]/location`; the screen is kept
 * awake; the card says what is happening. Stops when the booking moves on (the page then
 * refreshes), when the server refuses, and when this screen goes away. Its fixes are shared with the
 * Route card (P5-T04); coming back from another app (Google Maps) restarts a GPS watch the browser
 * may have dropped, so sharing resumes within seconds.
 */
export function JourneyTracker({ bookingId, t }: { bookingId: string; t: Messages["partner"]["journey"] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [phase, setPhase] = useState<Phase>("locating");
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const unsupported = hydrated && !("geolocation" in navigator);
  useWakeLock(true);

  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    const endJourney = beginJourney();
    const sender = createJourneySender({
      post: async (payload) => {
        const outcome = await postJourneyFix(bookingId, payload);
        setPhase(outcome.kind === "answered" ? "sharing" : "retrying");
        return outcome;
      },
      // The booking moved on (start code accepted, cancelled) or isn't theirs any more: the
      // refreshed page shows what comes next, without this card.
      onStop: () => router.refresh(),
    });
    let lastFixAt = Date.now();
    const start = () =>
      navigator.geolocation.watchPosition(
        (position) => {
          lastFixAt = Date.now();
          sender.push(position);
          const { latitude, longitude, heading } = position.coords;
          publishFix({ lat: latitude, lng: longitude, heading: Number.isFinite(heading) ? heading : null, at: lastFixAt });
          setPhase((p) => (p === "denied" ? "locating" : p));
        },
        (error) => {
          if (error.code === error.PERMISSION_DENIED) setPhase("denied");
        },
        WATCH_OPTIONS,
      );
    let watch = start();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastFixAt < RESTART_AFTER_MS) return;
      navigator.geolocation.clearWatch(watch);
      watch = start();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      navigator.geolocation.clearWatch(watch);
      sender.stop();
      publishFix(null);
      endJourney();
    };
  }, [bookingId, router]);

  const shown = unsupported ? "unsupported" : phase === "denied" ? "denied" : online ? phase : "offline";
  const problem = shown === "denied" || shown === "unsupported";

  return (
    <section aria-label={t.title} className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="journey-tracker">
      <p
        role="status"
        className={`flex items-start gap-2 text-sm font-semibold ${shown === "sharing" ? "text-green-700" : problem || shown === "offline" ? "text-red-600" : "text-ink"}`}
        data-testid="journey-sharing"
        data-phase={shown}
      >
        {shown === "sharing" ? (
          <span aria-hidden="true" className="mt-1 size-2.5 shrink-0 rounded-full bg-green-600 motion-safe:animate-pulse" />
        ) : shown === "locating" ? (
          <Loader2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 motion-safe:animate-spin" />
        ) : shown === "retrying" ? (
          <RefreshCw aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        ) : shown === "offline" ? (
          <WifiOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        ) : (
          <MapPinOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        )}
        <span>{t[shown]}</span>
      </p>
      {!unsupported ? (
        <p className="flex items-start gap-2 text-sm text-ink-muted" data-testid="journey-keep-open">
          <Smartphone aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{t.keepOpen}</span>
        </p>
      ) : null}
    </section>
  );
}
