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
