import type { EventProps } from "./events";
import { track } from "./track";
import { entrySource } from "./source";

/*
 * Booking funnel events (P2-T15, FR-D-15, ADR-018):
 *   service_viewed → booking_step_viewed 1, 2, 3 → booking_confirmed
 *   or booking_abandoned when the wizard is left without confirming (best effort).
 * Every event carries { service, locale, source } plus step and city once known. The open
 * funnel (service, last step, city) lives in sessionStorage so the abandon check can see it.
 */

const KEY = "gc-funnel";

type OpenFunnel = { service: string; step: number; city?: string };

function read(): OpenFunnel | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as OpenFunnel) : null;
  } catch {
    return null;
  }
}

function write(state: OpenFunnel | null) {
  try {
    if (state) sessionStorage.setItem(KEY, JSON.stringify(state));
    else sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

function currentLocale(): string {
  const first = location.pathname.split("/")[1];
  return first === "hi" ? "hi" : "en";
}

function common(service: string, city?: string): EventProps {
  return { service, locale: currentLocale(), source: entrySource(), ...(city ? { city } : {}) };
}

export function trackServiceViewed(service: string): void {
  track("service_viewed", common(service));
}

export function trackStepViewed(service: string, step: number, city?: string): void {
  const open = read();
  const knownCity = city ?? (open?.service === service ? open.city : undefined);
  write({ service, step, city: knownCity });
  track("booking_step_viewed", { ...common(service, knownCity), step });
}

export function trackConfirmed(service: string, city: string, extra: EventProps = {}): void {
  write(null);
  track("booking_confirmed", { ...common(service, city), step: 3, ...extra });
}

/** `left`: navigated elsewhere in the app; `closed`: the tab/page was closed or reloaded. */
export function trackWizardLeft(outcome: "left" | "closed"): void {
  const open = read();
  if (!open) return; // confirmed, or already reported
  write(null);
  track("booking_abandoned", { ...common(open.service, open.city), step: open.step, outcome });
}
