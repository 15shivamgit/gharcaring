import { bookingStatuses, type BookingStatus } from "@/lib/db/schema/enums";
import { distanceKm } from "@/lib/utils/geo";
import { isLiveStatus, LIVE_MAX_ACCURACY_M, LIVE_MIN_GAP_MS } from "./live";

/*
 * The partner app's live-location sender while travelling to a booking (07-module-live-tracking
 * §3, P5-T02). Pure rules — which fix to keep, when to send, what to send, what the answer means —
 * and `createJourneySender`, a small timer driver that JourneyTracker (P5-T03) feeds with GPS
 * fixes. No queue: only the latest fix matters.
 */

/** While moving, send about this often… */
export const SEND_INTERVAL_MS = 10_000;
/** …and only after moving at least this far since the last send. */
export const MIN_MOVE_M = 10;
/** Standing still (or arrived): send the latest fix this often, so the customer knows the app is alive. */
export const HEARTBEAT_MS = 30_000;
/** A fix older than this isn't sent (GPS lost), so the customer sees the point getting old. */
export const MAX_FIX_AGE_MS = 120_000;
/** How often the driver checks whether a send is due. */
export const TICK_MS = 1_000;
/** A GPS speed above this (m/s, 360 km/h) is a glitch; the server would refuse it. */
const MAX_SPEED_MPS = 100;

/** A GPS fix; `at` is when the phone took it (ms, the phone's own clock — only compared with itself). */
export type Fix = { lat: number; lng: number; heading: number | null; speed: number | null; accuracy: number | null; at: number };

/** The body of `POST /api/bookings/[id]/location` (`journeyLocationInput`); speed in m/s. */
export type JourneyPayload = { lat: number; lng: number; heading: number | null; speed: number | null; accuracy: number | null };

export type SenderState = {
  /** The latest good fix from the GPS. */
  latest: Fix | null;
  /** The last fix the server answered for, and when that try started. */
  lastSent: { fix: Fix; at: number } | null;
  /** When the last try started, answered or not (the 5 s gap counts from here). */
  lastTryAt: number | null;
};

export const INITIAL_SENDER_STATE: SenderState = { latest: null, lastSent: null, lastTryAt: null };

/** What `navigator.geolocation.watchPosition` gives (the parts we use). */
export type PositionLike = {
  coords: { latitude: number; longitude: number; accuracy: number | null; heading: number | null; speed: number | null };
  timestamp: number;
};

const finite = (n: number | null): n is number => n !== null && Number.isFinite(n);

/**
 * A browser position → a fix, or null without a usable position. Heading and speed are null or
 * NaN when standing still; a negative or impossible speed is dropped too.
 */
export function toFix(p: PositionLike): Fix | null {
  const { latitude: lat, longitude: lng, accuracy, heading, speed } = p.coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    lat,
    lng,
    heading: finite(heading) ? heading : null,
    speed: finite(speed) && speed >= 0 && speed <= MAX_SPEED_MPS ? speed : null,
    accuracy: finite(accuracy) ? accuracy : null,
    at: p.timestamp,
  };
}

/** Keeps the fix as the latest — unless it is less accurate than 100 m (the marker would jump). */
export function acceptFix(state: SenderState, fix: Fix): SenderState {
  if (fix.accuracy !== null && fix.accuracy > LIVE_MAX_ACCURACY_M) return state;
  return { ...state, latest: fix };
}

export type SendReason = "first" | "moved" | "heartbeat";

/**
 * The fix to send now, and why — or null. Never a fix older than 2 min, never within 5 s of the
 * last try. The first good fix goes at once; then every 10 s if it moved 10 m, else every 30 s.
 */
export function dueSend(state: SenderState, now: number): { fix: Fix; reason: SendReason } | null {
  const { latest, lastSent, lastTryAt } = state;
  if (!latest || now - latest.at > MAX_FIX_AGE_MS) return null;
  if (lastTryAt !== null && now - lastTryAt < LIVE_MIN_GAP_MS) return null;
  if (!lastSent) return { fix: latest, reason: "first" };
  const since = now - lastSent.at;
  if (since >= HEARTBEAT_MS) return { fix: latest, reason: "heartbeat" };
  if (since >= SEND_INTERVAL_MS && distanceKm(lastSent.fix, latest) * 1000 >= MIN_MOVE_M) return { fix: latest, reason: "moved" };
  return null;
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Coordinates to 5 decimals (≈ 1 m), heading to whole degrees 0–359, speed to 0.1 m/s, accuracy to whole metres. */
export function toPayload(fix: Fix): JourneyPayload {
  return {
    lat: round5(fix.lat),
    lng: round5(fix.lng),
    heading: fix.heading === null ? null : ((Math.round(fix.heading) % 360) + 360) % 360,
    speed: fix.speed === null ? null : Math.round(fix.speed * 10) / 10,
    accuracy: fix.accuracy === null ? null : Math.round(fix.accuracy),
  };
}

/** answered: the booking's current status · refused: stop · failed: drop this fix, try again later. */
export type SendOutcome = { kind: "answered"; status: BookingStatus } | { kind: "refused" } | { kind: "failed" };

const isBookingStatus = (s: unknown): s is BookingStatus => typeof s === "string" && (bookingStatuses as readonly string[]).includes(s);

/**
 * The route's answer → what the sender does. 200 `{ status }` → answered (also when the server
 * skipped the point, `saved: false`); 401 / 403 / 404 → refused (signed out, or not their job any
 * more); anything else (400, 429, 5xx, a broken body) → failed.
 */
export function outcomeOf(httpStatus: number, body: unknown): SendOutcome {
  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404) return { kind: "refused" };
  const status = body && typeof body === "object" && "status" in body ? body.status : undefined;
  if (httpStatus === 200 && isBookingStatus(status)) return { kind: "answered", status };
  return { kind: "failed" };
}

export type JourneySenderOptions = {
  /** Sends one payload and says how it went; a thrown error counts as failed. */
  post: (payload: JourneyPayload) => Promise<SendOutcome>;
  /** Called once if the sender stops by itself: with the new status, or null when the server refused. */
  onStop: (status: BookingStatus | null) => void;
  now?: () => number;
};

export type JourneySender = {
  /** A position from `watchPosition`; ignored once stopped. */
  push: (position: PositionLike) => void;
  /** Stops for good (status change, offline, leaving the job, unmount). Doesn't call `onStop`. */
  stop: () => void;
  readonly running: boolean;
};

/**
 * Checks every second whether a send is due (`dueSend`) and posts it — one at a time, the next
 * check only after the answer. Stops by itself when the booking has moved on or the server refuses.
 */
export function createJourneySender({ post, onStop, now = Date.now }: JourneySenderOptions): JourneySender {
  let state = INITIAL_SENDER_STATE;
  let running = true;
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(tick, TICK_MS);

  function stop() {
    running = false;
    clearTimeout(timer);
    timer = undefined;
  }

  function halt(status: BookingStatus | null) {
    stop();
    onStop(status);
  }

  async function tick() {
    const due = dueSend(state, now());
    if (due) {
      const at = now();
      state = { ...state, lastTryAt: at };
      const outcome = await post(toPayload(due.fix)).catch((): SendOutcome => ({ kind: "failed" }));
      if (!running) return; // stopped while the request was out
      if (outcome.kind === "refused") return halt(null);
      if (outcome.kind === "answered") {
        state = { ...state, lastSent: { fix: due.fix, at } };
        if (!isLiveStatus(outcome.status)) return halt(outcome.status);
      }
    }
    timer = setTimeout(tick, TICK_MS);
  }

  return {
    push(position) {
      const fix = running ? toFix(position) : null;
      if (fix) state = acceptFix(state, fix);
    },
    stop,
    get running() {
      return running;
    },
  };
}
