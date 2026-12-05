"use client";

import { useEffect, useRef, useState } from "react";
import { MapPinOff } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { announceOnline, onOnlineChange } from "@/lib/partner/online-event";
import { isDue, toLastKnownFix } from "@/lib/tracking/last-known";
import { journeyActive } from "@/lib/partner/journey-state";

/** How often the sender checks whether a fix is due (the fixes themselves go once a minute). */
const CHECK_MS = 15_000;

/**
 * The last-known location sender (P4-T06, 07-module-live-tracking §3), in the partner app layout
 * so it runs on every partner screen. While online and the app is visible: one low-accuracy fix
 * a minute to `POST /api/partner/location`. Hidden → paused; offline → stopped; during a journey
 * → paused, because each live point also updates the last-known one (P5-T03). A failed send is
 * dropped (the next one is fresher). If location is blocked, a note says job offers need it.
 */
export function LocationBeacon({ initialOnline, t }: { initialOnline: boolean; t: Messages["partner"]["location"] }) {
  const hydrated = useHydrated();
  const [online, setOnline] = useState(initialOnline);
  const [denied, setDenied] = useState(false);
  const lastTry = useRef<number | null>(null);
  const unsupported = hydrated && !("geolocation" in navigator);

  useEffect(() => onOnlineChange(setOnline), []);

  useEffect(() => {
    if (!online || !("geolocation" in navigator)) return;
    let stopped = false;
    lastTry.current = null; // just went online (or opened the app): send now

    async function send(coords: GeolocationCoordinates) {
      const fix = toLastKnownFix(coords);
      if (!fix || stopped) return;
      try {
        const res = await fetch("/api/partner/location", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(fix),
        });
        if (res.status === 401 || res.status === 403) stopped = true;
        else if (res.ok && ((await res.json()) as { online?: boolean }).online === false && !stopped) announceOnline(false);
      } catch {
        // offline or a network blip: drop it, the next fix is fresher
      }
    }

    function tick() {
      if (stopped || journeyActive() || document.visibilityState !== "visible" || !isDue(lastTry.current, Date.now())) return;
      lastTry.current = Date.now();
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (stopped) return;
          setDenied(false);
          void send(position.coords);
        },
        (error) => {
          if (!stopped && error.code === error.PERMISSION_DENIED) setDenied(true);
        },
        { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
      );
    }

    tick();
    const timer = window.setInterval(tick, CHECK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [online]);

  if (!online || !(denied || unsupported)) return null;
  return (
    <div className="mx-auto w-full max-w-xl px-4 pt-3 md:max-w-3xl">
      <p data-testid="location-off" className="flex items-start gap-2 rounded-[var(--radius-md)] bg-amber-100 px-3 py-2 text-sm text-amber-800">
        <MapPinOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>{unsupported ? t.unsupported : t.denied}</span>
      </p>
    </div>
  );
}
