import { estimateEta, etaSpeedKmh, observedSpeedKmh, SPEED_WINDOW_MS, type Eta, type LatLng, type Sample } from "./eta";
import { isLiveStatus, type JourneyLocation } from "./live";

/*
 * The customer's side of live tracking (07-module-live-tracking §4, P5-T06): polling the live
 * location, the speed samples, and what the booking detail's card shows. Pure, plus a small timer
 * driver like the sender's, so it is unit-tested with fake timers.
 */

/** Poll this often while the page is visible… */
export const RECEIVE_POLL_MS = 10_000;
/** …and this often after 3 failed requests in a row. */
export const RECEIVE_BACKOFF_MS = 30_000;
export const BACKOFF_AFTER_FAILURES = 3;
/** No new point for longer than this: "Last updated N min ago" + Call. */
export const STALE_AFTER_MS = 60_000;
/** …and longer than this: "Location not available right now". */
export const LOST_AFTER_MS = 5 * 60_000;

export const pollDelayMs = (failures: number): number => (failures >= BACKOFF_AFTER_FAILURES ? RECEIVE_BACKOFF_MS : RECEIVE_POLL_MS);

/** One poll: the answer, "gone" (401 / 404: signed out, not theirs), or null (failed — try again). */
export type LocationPoll = JourneyLocation | "gone" | null;

/** `GET /api/bookings/[id]/location` from the browser. */
export async function fetchJourneyLocation(bookingId: string): Promise<LocationPoll> {
  try {
    const res = await fetch(`/api/bookings/${bookingId}/location`, { cache: "no-store", headers: { accept: "application/json" } });
    if (res.status === 401 || res.status === 404) return "gone";
    if (!res.ok) return null;
    return (await res.json()) as JourneyLocation;
  } catch {
    return null;
  }
}

/**
 * A new point (a later `updatedAt`, server time) joins the samples the speed is measured on; points
 * more than 5 min older than it go.
 */
export function addSample(samples: readonly Sample[], location: JourneyLocation): readonly Sample[] {
  if (!location.position || !location.updatedAt) return samples;
  const at = Date.parse(location.updatedAt);
  const last = samples.at(-1);
  if (last && at <= last.at) return samples;
  const { lat, lng } = location.position;
  return [...samples.filter((s) => at - s.at <= SPEED_WINDOW_MS), { lat, lng, at }];
}

/** The server's clock now: its answer time plus how long ago the answer came (this device's clock only measures that gap). */
export function serverNow(location: JourneyLocation, receivedAt: number, now: number): number {
  return Date.parse(location.serverTime) + Math.max(0, now - receivedAt);
}

/** "Last updated N min ago": whole minutes, at least 1. */
export const minutesAgo = (ageMs: number): number => Math.max(1, Math.floor(ageMs / 60_000));

export type LiveView =
  | { kind: "ended" }
  | { kind: "arrived" }
  /** No point yet; `call` once the journey is a minute old. */
  | { kind: "waiting"; call: boolean }
  | { kind: "lost" }
  /** `eta` is null without a home pin. */
  | { kind: "live" | "stale"; ageMs: number; eta: Eta | null };

/**
 * What the card shows (07 §4). `receivedAt` and `now` are this device's clock; ages are on the
 * server's. With the trip's route (P5-T06, from `…/route`) the ETA follows the road while the
 * technician is within 500 m of it; otherwise it is the straight line × 1.4.
 */
export function liveView({
  location,
  receivedAt,
  now,
  home,
  journeyStartedAt,
  samples,
  route = null,
}: {
  location: JourneyLocation;
  receivedAt: number;
  now: number;
  home: LatLng | null;
  journeyStartedAt: string | null;
  samples: readonly Sample[];
  route?: readonly LatLng[] | null;
}): LiveView {
  if (!isLiveStatus(location.status)) return { kind: "ended" };
  if (location.status === "arrived") return { kind: "arrived" };
  const at = serverNow(location, receivedAt, now);
  if (!location.position || !location.updatedAt) {
    const since = journeyStartedAt ? at - Date.parse(journeyStartedAt) : 0;
    return since > LOST_AFTER_MS ? { kind: "lost" } : { kind: "waiting", call: since > STALE_AFTER_MS };
  }
  const ageMs = Math.max(0, at - Date.parse(location.updatedAt));
  if (ageMs > LOST_AFTER_MS) return { kind: "lost" };
  const eta = home ? estimateEta({ position: location.position, home, route, speedKmh: etaSpeedKmh(observedSpeedKmh(samples, at)) }) : null;
  return { kind: ageMs > STALE_AFTER_MS ? "stale" : "live", ageMs, eta };
}

type VisibilitySource = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/**
 * Polls at once and then every 10 s while the page is visible (30 s after 3 failures in a row);
 * pauses while hidden and checks at once on return. Stops for good on a non-live status (after
 * reporting it), on "gone" (then `onGone`), or `stop()`.
 */
export function createLocationPoller({
  fetchLocation,
  onLocation,
  onGone,
  doc,
  now = Date.now,
}: {
  fetchLocation: () => Promise<LocationPoll>;
  onLocation: (location: JourneyLocation, receivedAt: number) => void;
  onGone: () => void;
  doc: VisibilitySource;
  now?: () => number;
}): { stop: () => void } {
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let inFlight = false;
  const visible = () => doc.visibilityState === "visible";

  function clear() {
    clearTimeout(timer);
    timer = undefined;
  }

  function schedule() {
    clear();
    if (!stopped && visible()) timer = setTimeout(tick, pollDelayMs(failures));
  }

  async function tick() {
    if (stopped || inFlight) return;
    inFlight = true;
    clear();
    const result = await fetchLocation().catch((): LocationPoll => null);
    inFlight = false;
    if (stopped) return;
    if (result === "gone") {
      stop();
      return onGone();
    }
    if (result === null) failures += 1;
    else {
      failures = 0;
      onLocation(result, now());
      if (!isLiveStatus(result.status)) return stop();
    }
    schedule();
  }

  function onVisibility() {
    if (visible()) void tick();
    else clear();
  }

  function stop() {
    stopped = true;
    clear();
    doc.removeEventListener("visibilitychange", onVisibility);
  }

  doc.addEventListener("visibilitychange", onVisibility);
  if (visible()) void tick();
  return { stop };
}
