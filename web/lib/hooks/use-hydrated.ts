"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/**
 * false in the server HTML and until React has hydrated, then true. Use it to keep a
 * JavaScript-only form from being submitted natively (as a GET with its fields in the URL)
 * when someone presses Enter before the page's script has loaded.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
