"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPinOff, RefreshCw, Smartphone, WifiOff } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { createJourneySender, outcomeOf, type JourneyPayload, type SendOutcome } from "@/lib/tracking/sender";
import { beginJourney } from "@/lib/partner/journey-state";
import { useWakeLock } from "@/lib/hooks/use-wake-lock";
import { useHydrated } from "@/lib/hooks/use-hydrated";

type Phase = "locating" | "sharing" | "retrying" | "denied";

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

async function postFix(bookingId: string, payload: JourneyPayload): Promise<SendOutcome> {
  try {
    const res = await fetch(`/api/bookings/${bookingId}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    return outcomeOf(res.status, await res.json().catch(() => null));
  } catch {
    return { kind: "failed" }; // no network: dropped, the next try sends the latest fix
  }
}

/**
 * Shares the technician's live position while they travel to the job (P5-T03, 07 §2–§3, §5),
 * on the job detail while `on_the_way` / `arrived`. GPS fixes from `watchPosition` go through the
 * sender rules (lib/tracking/sender.ts) to `POST /api/bookings/[id]/location`; the screen is kept
 * awake; the card says what is happening. Stops when the booking moves on (the page then
 * refreshes), when the server refuses, and when this screen goes away.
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
        const outcome = await postFix(bookingId, payload);
        setPhase(outcome.kind === "answered" ? "sharing" : "retrying");
        return outcome;
      },
      // The booking moved on (start code accepted, cancelled) or isn't theirs any more: the
      // refreshed page shows what comes next, without this card.
      onStop: () => router.refresh(),
    });
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        sender.push(position);
        setPhase((p) => (p === "denied" ? "locating" : p));
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) setPhase("denied");
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    return () => {
      navigator.geolocation.clearWatch(watch);
      sender.stop();
      endJourney();
    };
  }, [bookingId, router]);

  const shown = unsupported ? "unsupported" : phase === "denied" ? "denied" : online ? phase : "offline";
  const problem = shown === "denied" || shown === "unsupported";

  return (
    <section aria-label={t.title} className="space-y-2 rounded-[var(--radius-lg)] border border-border bg-surface p-4" data-testid="journey-tracker">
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
