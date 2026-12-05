"use client";

import { useEffect } from "react";

/**
 * Keeps the screen on while `enabled` (P5-T03, 07 §5): browsers stop GPS when the screen locks.
 * The browser drops the lock whenever the page is hidden, so it is taken again on return. Without
 * the Wake Lock API (or when it is refused, e.g. battery saver) nothing happens; the screen's
 * "keep this screen open" note still asks.
 */
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;

    async function acquire() {
      if (done || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (done) void sentinel.release();
        else lock = sentinel;
      } catch {
        // Refused: the note on screen still asks them to keep it open.
      }
    }

    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release().catch(() => {});
    };
  }, [enabled]);
}
