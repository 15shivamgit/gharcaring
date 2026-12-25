"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { KeyRound, Loader2, MapPinCheck, Navigation, Phone } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { ARRIVAL_RADIUS_M } from "@/lib/bookings/job-rules";
import { distanceKm, formatDistance } from "@/lib/utils/geo";
import { markArrivedAction, startJourneyAction, type JobActionResult } from "@/lib/actions/partner-jobs";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";
import { StartCodeSheet } from "./start-code-sheet";

type Fix = { lat: number; lng: number };
type Located = { fix: Fix } | { error: "denied" | "unavailable" | "unsupported" };
type ErrorKey = keyof Messages["errors"];

/**
 * One GPS reading. "unavailable" (timeout, no signal) is not a permission problem. A precise
 * reading (arrival) must be recent — at most 10 s old, never the one from the start of the trip.
 * On the way, the journey card's GPS watch (P5-T03) keeps the browser's reading current, so this
 * is usually instant; asking for a brand-new one (maximumAge 0) would wait for the watch's next
 * update.
 */
function locate(precise: boolean): Promise<Located> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve({ error: "unsupported" });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ fix: { lat: p.coords.latitude, lng: p.coords.longitude } }),
      (e) => resolve({ error: e.code === e.PERMISSION_DENIED ? "denied" : "unavailable" }),
      { enableHighAccuracy: precise, timeout: 15_000, maximumAge: precise ? 10_000 : 300_000 },
    );
  });
}

export type JobActionStatus = "assigned" | "on_the_way" | "arrived";

/**
 * The job detail's sticky bottom action (P3-T08, FR-M-09): exactly one step for the status —
 * Start journey (opens 2 h before the slot; needs location permission), I've arrived (warns
 * when > 300 m from the pin), or Enter start code. The server checks every rule again;
 * a successful step refreshes the page, which renders the next one.
 */
export function JobActionBar({
  bookingId,
  status,
  opensAt,
  startOpen,
  startsLabel,
  pin,
  triesLeft,
  support,
  locale,
  t,
  te,
}: {
  bookingId: string;
  status: JobActionStatus;
  /** ISO time Start journey opens (for `assigned`). */
  opensAt: string;
  /** Already open when the page was rendered. */
  startOpen: boolean;
  /** "You can start the journey at 7:00 am." */
  startsLabel: string;
  pin: Fix | null;
  triesLeft: number;
  support: { href: string; label: string } | null;
  locale: Locale;
  t: Messages["partner"]["job"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const noNetwork = useOffline(); // P6-T08: no network, nothing to send; the global banner says why
  const [open, setOpen] = useState(startOpen);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"location" | "far" | "code" | null>(null);
  const [locationIssue, setLocationIssue] = useState<"denied" | "unsupported">("denied");
  const [farBy, setFarBy] = useState(0);
  const farFix = useRef<Fix | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  // The button wakes up by itself when the start window opens while the page is on screen.
  useEffect(() => {
    if (open) return;
    const id = setTimeout(() => setOpen(true), Math.max(0, Date.parse(opensAt) - Date.now()));
    return () => clearTimeout(id);
  }, [open, opensAt]);

  function send(work: () => Promise<JobActionResult>) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) {
          setSheet(null);
          return;
        }
        if (result.code === "INVALID_TRANSITION") router.refresh(); // someone else moved the job on
        if (result.code === "NOT_ALLOWED" && status === "assigned") return setProblem(startsLabel);
        setProblem(te[(result.code in te ? result.code : "generic") as ErrorKey]);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  async function startJourney() {
    if (sending.current || locating) return;
    setProblem(null);
    setLocating(true);
    const where = await locate(false);
    setLocating(false);
    if ("error" in where && where.error !== "unavailable") {
      setLocationIssue(where.error);
      setSheet("location");
      return;
    }
    send(() => startJourneyAction(bookingId));
  }

  async function arrived() {
    if (sending.current || locating) return;
    setProblem(null);
    setLocating(true);
    const where = await locate(true);
    setLocating(false);
    const fix = "fix" in where ? where.fix : null;
    const metres = fix && pin ? Math.round(distanceKm(fix, pin) * 1000) : null;
    if (metres !== null && metres > ARRIVAL_RADIUS_M) {
      farFix.current = fix;
      setFarBy(metres);
      setSheet("far");
      return;
    }
    send(() => markArrivedAction(bookingId, fix));
  }

  const busy = pending || locating;
  const locked = status === "arrived" && triesLeft <= 0;

  return (
    <div
      className="sticky bottom-20 z-10 -mx-4 space-y-2 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur md:bottom-4 md:mx-0 md:rounded-(--radius-lg) md:border lg:mt-auto"
      data-testid="job-action-bar"
    >
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}

      {status === "assigned" ? (
        <>
          {!open ? <p className="text-sm font-medium text-ink-muted">{startsLabel}</p> : null}
          <Button variant="cta" size="lg" block disabled={!hydrated || busy || !open || noNetwork} onClick={startJourney} data-testid="job-action">
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Navigation aria-hidden="true" />}
            {locating ? t.locating : pending ? t.saving : t.startJourney}
          </Button>
        </>
      ) : null}

      {status === "on_the_way" ? (
        <Button variant="cta" size="lg" block disabled={!hydrated || busy || noNetwork} onClick={arrived} data-testid="job-action">
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <MapPinCheck aria-hidden="true" />}
          {locating ? t.locating : pending ? t.saving : t.arrived}
        </Button>
      ) : null}

      {status === "arrived" && locked ? (
        <div className="space-y-2" data-testid="start-code-locked">
          <p className="text-sm font-medium text-red-600">{t.lockedBody}</p>
          {support ? (
            <a href={support.href} className={buttonVariants({ variant: "primary", size: "lg", block: true })}>
              <Phone aria-hidden="true" />
              {t.callSupport}
            </a>
          ) : (
            <p className="text-sm text-ink-muted">{t.noSupport}</p>
          )}
        </div>
      ) : null}

      {status === "arrived" && !locked ? (
        <Button variant="cta" size="lg" block disabled={!hydrated || noNetwork} onClick={() => setSheet("code")} data-testid="job-action">
          <KeyRound aria-hidden="true" />
          {t.enterCode}
        </Button>
      ) : null}

      {status === "assigned" ? (
        <Sheet open={sheet === "location"} onClose={() => setSheet(null)} title={t.locationTitle} closeLabel={t.close}>
          {locationIssue === "unsupported" ? (
            <p className="text-sm">{t.locationUnsupported}</p>
          ) : (
            <div className="space-y-3 text-sm" data-testid="location-help">
              <p>{t.locationBody}</p>
              <ol className="list-decimal space-y-2 pl-5">
                <li>{t.locationStep1}</li>
                <li>{t.locationStep2}</li>
                <li>{t.locationStep3}</li>
              </ol>
            </div>
          )}
          <Button
            variant="cta"
            block
            onClick={() => {
              setSheet(null);
              void startJourney();
            }}
          >
            {t.tryAgain}
          </Button>
        </Sheet>
      ) : null}

      {status === "on_the_way" ? (
        <Sheet open={sheet === "far"} onClose={() => setSheet(null)} title={t.farTitle} closeLabel={t.close}>
          <p className="rounded-md bg-orange-50 p-3 text-sm font-medium text-orange-700" data-testid="far-warning">
            {fmt(t.farBody, { distance: formatDistance(farBy, locale) })}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button variant="cta" block disabled={pending || noNetwork} onClick={() => send(() => markArrivedAction(bookingId, farFix.current))}>
              {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {t.farConfirm}
            </Button>
            <Button variant="outline" block onClick={() => setSheet(null)}>
              {t.farCancel}
            </Button>
          </div>
        </Sheet>
      ) : null}

      {status === "arrived" ? (
        <StartCodeSheet open={sheet === "code"} onClose={() => setSheet(null)} bookingId={bookingId} triesLeft={triesLeft} support={support} t={t} te={te} />
      ) : null}
    </div>
  );
}
