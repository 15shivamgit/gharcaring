import type { BookingStatus } from "@/lib/db/schema/enums";
import { isFinal } from "@/lib/bookings/state";

/*
 * Booking status polling (P2-T08, ADR-030 §6). No React and no DOM globals, so it is unit-tested
 * with fake timers; useBookingStatus wraps it.
 *
 *   - polls every `intervalMs` while the booking is not final AND the tab is visible
 *   - pauses while hidden; checks at once when the tab becomes visible again
 *   - stops for good on a final status or when the server answers "gone" (401/404)
 */

export const POLL_INTERVAL_MS = 10_000;

export type StatusSnapshot = { status: BookingStatus; updatedAt: string };

/** What one poll returned: a snapshot, "gone" (no longer allowed / not found), or null (network error, try later). */
export type PollResult<T extends StatusSnapshot> = T | "gone" | null;

export function shouldPoll(status: BookingStatus, visible: boolean): boolean {
  return visible && !isFinal(status);
}

type VisibilitySource = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

export function createStatusPoller<T extends StatusSnapshot>({
  initial,
  fetchStatus,
  onChange,
  doc,
  intervalMs = POLL_INTERVAL_MS,
}: {
  initial: StatusSnapshot;
  fetchStatus: () => Promise<PollResult<T>>;
  /** Called when updatedAt differs from the last known snapshot. */
  onChange: (next: T) => void;
  doc: VisibilitySource;
  intervalMs?: number;
}) {
  let current: StatusSnapshot = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let inFlight = false;

  const visible = () => doc.visibilityState === "visible";
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const schedule = () => {
    clear();
    if (!stopped && shouldPoll(current.status, visible())) timer = setTimeout(tick, intervalMs);
  };

  async function tick() {
    if (stopped || inFlight) return;
    inFlight = true;
    clear();
    try {
      const next = await fetchStatus();
      if (next === "gone") return stop();
      if (next && next.updatedAt !== current.updatedAt) {
        current = next;
        onChange(next);
      }
    } catch {
      // Network trouble: keep the last state and try again next round.
    } finally {
      inFlight = false;
      schedule();
    }
  }

  function onVisibility() {
    if (shouldPoll(current.status, visible())) void tick();
    else clear();
  }

  function stop() {
    stopped = true;
    clear();
    doc.removeEventListener("visibilitychange", onVisibility);
  }

  doc.addEventListener("visibilitychange", onVisibility);
  schedule();

  return { stop, isPolling: () => timer !== undefined };
}
