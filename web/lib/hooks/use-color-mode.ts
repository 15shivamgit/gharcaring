"use client";

import { useSyncExternalStore } from "react";
import { currentColorMode, type ColorMode } from "@/lib/brand/color-mode";

function subscribe(onChange: () => void): () => void {
  // The head script also switches with the phone's setting: watch the class itself.
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const modeNow = () => currentColorMode(document.documentElement);
const unknownOnServer = () => null;

/**
 * The colour mode on screen (guides/03 §2.1), live: it follows the toggle and the phone's setting.
 * `null` on the server and during hydration — the choice lives only on the device.
 */
export function useColorMode(): ColorMode | null {
  return useSyncExternalStore(subscribe, modeNow, unknownOnServer);
}
