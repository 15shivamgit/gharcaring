/*
 * Whether a journey is being tracked on this phone right now (P5-T03, 07 §3). The journey's live
 * posts also refresh the last-known location, so the location beacon (P4-T06) checks this and
 * pauses meanwhile. Module state, shared by every component in the partner app.
 */

let active = 0;

/** Marks a journey as tracked; call the returned function (once is enough) when it ends. */
export function beginJourney(): () => void {
  active += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    active -= 1;
  };
}

export const journeyActive = (): boolean => active > 0;

/** The tracker's latest GPS fix, for the Route card (P5-T04: one GPS watch, shared). */
export type JourneyFix = { lat: number; lng: number; heading: number | null; at: number };

let fix: JourneyFix | null = null;
const listeners = new Set<() => void>();

export function publishFix(next: JourneyFix | null): void {
  fix = next;
  for (const listener of listeners) listener();
}

export function subscribeFix(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const currentFix = (): JourneyFix | null => fix;
