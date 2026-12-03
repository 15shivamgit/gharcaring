import type { AnalyticsEvent, EventProps } from "./events";

/*
 * Client-side event sender (P0-T12, ADR-018). Tiny on purpose: sendBeacon so it never blocks
 * navigation, fetch keepalive as the fallback, a random anonymous id kept in localStorage.
 * Failures are ignored — analytics must never break the app.
 */

const KEY = "gc-anon-id";

function anonId(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID().replaceAll("-", "");
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return "nostorage000000000"; // private mode etc.: still counted, just not linked
  }
}

export function track(event: AnalyticsEvent, props: EventProps = {}): void {
  try {
    const body = JSON.stringify({ event, anonId: anonId(), props });
    const blob = new Blob([body], { type: "application/json" });
    if (!navigator.sendBeacon?.("/api/events", blob)) {
      void fetch("/api/events", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
    }
  } catch {
    // ignore
  }
}
