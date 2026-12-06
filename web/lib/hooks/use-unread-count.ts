"use client";

import { useEffect, useState } from "react";
import { UNREAD_EVENT, fetchUnread } from "@/lib/notifications/client";

/** How often the Alerts badge asks while the app is visible (P6-T04, 03 §5). */
export const UNREAD_POLL_MS = 60_000;

/**
 * The caller's unread notifications for the Alerts badge (P6-T04): null until the first answer.
 * Asks when mounted, every 60 s while the tab is visible and at once when it comes back into
 * view; pauses while hidden; stops when signed out (and then shows nothing). A count announced
 * after marking read (`UNREAD_EVENT`) is taken as is and restarts the 60 s wait.
 * `enabled: false` does nothing.
 */
export function useUnreadCount(enabled: boolean): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let inFlight = false;

    const visible = () => document.visibilityState === "visible";
    const clear = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const schedule = () => {
      clear();
      if (visible()) timer = setTimeout(load, UNREAD_POLL_MS); // callers have checked `stopped`
    };

    async function load() {
      if (stopped || inFlight) return;
      inFlight = true;
      clear();
      const result = await fetchUnread();
      inFlight = false;
      if (stopped) return;
      if (result === "gone") {
        stopped = true;
        setCount(null);
        return;
      }
      if (result !== null) setCount(result);
      schedule();
    }

    const onVisibility = () => {
      if (visible()) void load();
      else clear();
    };
    const onAnnounce = (event: Event) => {
      if (stopped) return;
      const next = (event as CustomEvent<unknown>).detail;
      if (typeof next === "number") setCount(next);
      if (!inFlight) schedule();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(UNREAD_EVENT, onAnnounce);
    if (visible()) void load();

    return () => {
      stopped = true;
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(UNREAD_EVENT, onAnnounce);
    };
  }, [enabled]);

  return enabled ? count : null;
}
