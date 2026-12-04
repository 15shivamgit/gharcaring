"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Re-renders the page on the server when the app comes back to the foreground (P3-T04), so a
 * partner who reopens the PWA sees a decision made meanwhile — the server then routes an
 * approved partner home. No timers: approval push notifications come in Phase 6.
 */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router]);
  return null;
}
