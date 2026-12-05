"use client";

import { useSyncExternalStore } from "react";

/** How often the clock moves on. Ages on screen are shown in minutes; 5 s keeps the 60 s / 5 min switches prompt. */
export const NOW_TICK_MS = 5_000;

const listeners = new Set<() => void>();
let now = 0;
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (listeners.size === 1) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, NOW_TICK_MS);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) clearInterval(timer);
  };
}

/**
 * This device's clock, moving every 5 s — or null in the server HTML, while hydrating and before
 * the first subscription (so server and client render the same thing). Callers fall back to a
 * time they already have, e.g. the server's answer time.
 */
export function useNow(): number | null {
  return useSyncExternalStore(
    subscribe,
    () => (listeners.size > 0 ? now : null),
    () => null,
  );
}
