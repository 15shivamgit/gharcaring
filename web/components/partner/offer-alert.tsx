"use client";

import { useEffect, useId, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Clock, IndianRupee, MapPin } from "lucide-react";
import type { OfferView } from "@/lib/data/offers";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { respondOfferAction } from "@/lib/actions/partner-app";
import { onOnlineChange } from "@/lib/partner/online-event";
import { jobDay } from "@/lib/partner/job-day";
import { announceSeconds, offerDistance, secondsLeft } from "@/lib/partner/offer";
import { alertNewOffer, unlockOfferSound } from "@/lib/partner/offer-alert-sound";
import { formatINR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { CountdownRing } from "@/components/shared/countdown-ring";
import { ServiceIcon } from "@/components/shared/service-icon";

/** How often the app asks for an offer while online and visible (03 §5). */
const POLL_MS = 10_000;
const TICK_MS = 250;
const EXPIRED_CLOSE_MS = 3_000;
const GONE_CLOSE_MS = 5_000;
/** The phone's deadline trails the server's by the request time: "gone" this close to it is "time up". */
const EXPIRY_SLACK_MS = 2_000;

export type OfferAlertText = {
  offer: Messages["partner"]["offer"];
  slots: Messages["slots"];
  today: string;
  tomorrow: string;
  generic: string;
  network: string;
};

type Phase = "open" | "sending" | "expired" | "gone";
type State = { offer: OfferView | null; deadline: number; now: number; phase: Phase; spoken: number | null; error: string | null };
type Action =
  | { type: "poll"; offer: OfferView | null; at: number }
  | { type: "tick"; at: number }
  | { type: "sending" }
  | { type: "failed"; gone: boolean; error: string | null }
  | { type: "close" };

const CLOSED: State = { offer: null, deadline: 0, now: 0, phase: "open", spoken: null, error: null };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "poll": {
      if (state.phase === "sending") return state; // the answer decides
      if (action.offer) {
        if (state.offer?.id === action.offer.id) return state; // same offer: keep its own countdown
        return { offer: action.offer, deadline: action.at + action.offer.remainingMs, now: action.at, phase: "open", spoken: null, error: null };
      }
      // Gone from the server while still on screen: taken away (staff, customer) or just run out.
      if (state.offer && state.phase === "open") return { ...state, now: action.at, phase: action.at >= state.deadline - EXPIRY_SLACK_MS ? "expired" : "gone" };
      return state;
    }
    case "tick": {
      if (!state.offer || state.phase !== "open") return state;
      const seconds = secondsLeft(state.deadline, action.at);
      if (seconds === 0) return { ...state, now: action.at, phase: "expired" };
      return { ...state, now: action.at, spoken: announceSeconds(seconds) ? seconds : state.spoken };
    }
    case "sending":
      return state.offer && state.phase === "open" ? { ...state, phase: "sending", error: null } : state;
    case "failed":
      if (!state.offer) return state;
      return action.gone ? { ...state, phase: "gone", error: null } : { ...state, phase: "open", error: action.error };
    case "close":
      return CLOSED;
  }
}

/**
 * The incoming job offer (P4-T08, 08 "Partner — Offer"), over every partner screen. While the
 * partner is online and the app is visible it asks `GET /api/partner/offers` every ~10 s (and at
 * once on coming back into view or going online). A new offer opens a full-screen dialog with a
 * chime and a vibration: service, area (never the address), distance, day + slot, fee and the
 * countdown. Accept → the job; Reject → gone; time up or taken away → a short note, then closed.
 */
export function OfferAlert({ initialOnline, locale, t }: { initialOnline: boolean; locale: Locale; t: OfferAlertText }) {
  const router = useRouter();
  const noNetwork = useOffline(); // P6-T08: no network, nothing to send; the global banner says why
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const detailsId = useId();
  const [online, setOnline] = useState(initialOnline);
  const [state, dispatch] = useReducer(reducer, CLOSED);
  /** Offers already answered, run out or taken away: a late poll mustn't bring one back. */
  const finished = useRef(new Set<string>());

  useEffect(() => onOnlineChange(setOnline), []);

  // Sound is allowed only after a tap; the first one (going online, usually) unlocks it.
  useEffect(() => {
    window.addEventListener("pointerdown", unlockOfferSound, { once: true });
    return () => window.removeEventListener("pointerdown", unlockOfferSound);
  }, []);

  // The poll: online and visible only.
  useEffect(() => {
    if (!online) return;
    let stopped = false;
    let busy = false;

    async function poll() {
      if (stopped || busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const res = await fetch("/api/partner/offers", { cache: "no-store" });
        if (res.status === 401 || res.status === 403) stopped = true;
        else if (res.ok && !stopped) {
          const { offer } = (await res.json()) as { offer: OfferView | null };
          dispatch({ type: "poll", offer: offer && !finished.current.has(offer.id) ? offer : null, at: Date.now() });
        }
      } catch {
        // offline or a blip: the next poll tries again
      } finally {
        busy = false;
      }
    }

    void poll();
    const timer = window.setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [online]);

  // The countdown.
  const ticking = state.offer !== null && state.phase === "open";
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => dispatch({ type: "tick", at: Date.now() }), TICK_MS);
    return () => window.clearInterval(timer);
  }, [ticking]);

  // "Time's up" / "no longer available" close by themselves.
  const closing = state.offer !== null && (state.phase === "expired" || state.phase === "gone") ? state.phase : null;
  const closingId = closing ? state.offer?.id : undefined;
  useEffect(() => {
    if (closingId) finished.current.add(closingId);
  }, [closingId]);
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => dispatch({ type: "close" }), closing === "expired" ? EXPIRED_CLOSE_MS : GONE_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  // A new offer: chime + vibration, once per offer.
  const ringFor = state.offer && (state.phase === "open" || state.phase === "sending") ? state.offer.id : null;
  useEffect(() => {
    if (ringFor) alertNewOffer();
  }, [ringFor]);

  // The native dialog: focus trap and an inert background, from the browser.
  const visible = state.offer !== null;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (visible && !dialog.open) dialog.showModal();
    if (!visible && dialog.open) dialog.close();
  }, [visible]);

  async function answer(accept: boolean) {
    const offer = state.offer;
    if (!offer || state.phase !== "open") return;
    finished.current.add(offer.id);
    if (!accept) {
      dispatch({ type: "close" }); // nothing to wait for
      void respondOfferAction(offer.id, false).catch(() => undefined);
      return;
    }
    dispatch({ type: "sending" });
    try {
      const result = await respondOfferAction(offer.id, true);
      if (result.ok) {
        dispatch({ type: "close" });
        router.push(`/${locale}/partner/jobs/${result.bookingId}`);
        return;
      }
      const gone = result.code === "OFFER_NO_LONGER_AVAILABLE" || result.code === "NOT_FOUND";
      if (!gone) finished.current.delete(offer.id);
      dispatch({ type: "failed", gone, error: t.generic });
    } catch {
      finished.current.delete(offer.id);
      dispatch({ type: "failed", gone: false, error: navigator.onLine ? t.generic : t.network });
    }
  }

  const offer = state.offer;
  const o = t.offer;
  const seconds = offer ? (state.phase === "expired" ? 0 : secondsLeft(state.deadline, state.now)) : 0;
  const distance = offer ? offerDistance(offer.distanceM, locale) : null;

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={detailsId}
      data-testid="offer-alert"
      // Escape doesn't dismiss an offer: the answer is Accept or Reject (or waiting it out).
      onCancel={(event) => event.preventDefault()}
      className="m-0 h-dvh max-h-none w-full max-w-none bg-surface p-0 text-ink backdrop:bg-ink/60 dark:backdrop:bg-navy-900/80 sm:m-auto sm:h-auto sm:max-w-md sm:rounded-(--radius-lg)"
    >
      {offer && distance ? (
        <div className="flex min-h-full flex-col items-center gap-5 px-5 pt-8 pb-6">
          <h2 id={titleId} className="text-xl font-bold">
            {o.title}
          </h2>
          <CountdownRing seconds={seconds} total={Math.round(offer.totalMs / 1000)} unit={o.secondsUnit} />
          <p className="sr-only" aria-live="polite">
            {state.spoken !== null ? fmt(o.secondsLeft, { seconds: state.spoken }) : ""}
          </p>

          <div id={detailsId} className="w-full space-y-3 rounded-(--radius-lg) border border-border p-4">
            <p className="flex items-center gap-3 text-lg font-semibold">
              <ServiceIcon icon={offer.category.icon} className="size-11 shrink-0" />
              <span data-testid="offer-service">{locale === "hi" ? offer.category.nameHi : offer.category.nameEn}</span>
            </p>
            <p className="flex items-start gap-2">
              <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
              <span data-testid="offer-place">
                {[offer.area, offer.city].filter(Boolean).join(", ")} · {fmt(distance.unit === "m" ? o.distanceM : o.distanceKm, { value: distance.value })}
              </span>
            </p>
            <p className="flex items-start gap-2">
              <Clock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
              <span data-testid="offer-when">
                {jobDay(offer.scheduledDate, offer.today, locale, t)} · {t.slots[offer.timeSlot]}
              </span>
            </p>
            <p className="flex items-start gap-2">
              <IndianRupee aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
              <span data-testid="offer-fee">
                {offer.plan
                  ? offer.plan.payPaise !== null
                    ? fmt(o.planPay, { amount: formatINR(offer.plan.payPaise, locale) })
                    : o.planFee
                  : fmt(o.fee, { amount: formatINR(offer.inspectionFeePaise, locale) })}
              </span>
            </p>
          </div>

          <div role="status" className="w-full text-center">
            {state.phase === "expired" ? <p className="font-semibold text-ink">{o.expired}</p> : null}
            {state.phase === "gone" ? <p className="font-semibold text-ink">{o.gone}</p> : null}
            {state.error ? <p className="text-sm font-medium text-red-600">{state.error}</p> : null}
          </div>

          <div className="mt-auto w-full">
            {state.phase === "gone" ? (
              <Button variant="primary" size="lg" block onClick={() => dispatch({ type: "close" })}>
                {o.ok}
              </Button>
            ) : state.phase === "expired" ? null : (
              <div className="grid grid-cols-[1fr_2fr] gap-3">
                <Button variant="outline" size="lg" disabled={state.phase !== "open" || noNetwork} onClick={() => void answer(false)}>
                  {o.reject}
                </Button>
                <Button variant="success" size="lg" disabled={state.phase !== "open" || noNetwork} aria-busy={state.phase === "sending"} onClick={() => void answer(true)}>
                  {state.phase === "sending" ? o.accepting : o.accept}
                </Button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
