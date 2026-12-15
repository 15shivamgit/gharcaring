"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { POPUP_DELAY_MS, POPUP_SCROLL_SHARE, popupAllowed, type PopupView } from "@/lib/cms/popups";
import { consentBannerOpen, subscribeConsent } from "@/lib/consent/consent";
import type { PopupText } from "./popup-dialog";

/*
 * A popup's watcher (AC-T22, 09 §7.12): tiny, on the page from the start. It waits for the trigger
 * (10 s after load, or half the page scrolled — never on first paint), for the cookie banner to be
 * answered, and only on an allowed screen; then it loads the overlay (its own chunk) and marks the
 * popup as shown on this device, so it never shows here again.
 */

export const POPUPS_SEEN_KEY = "gc-popups-seen";
const KEEP = 50;

function seen(id: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(POPUPS_SEEN_KEY) ?? "[]") as unknown[]).includes(id);
  } catch {
    return false;
  }
}

function markSeen(id: string) {
  try {
    const list = (JSON.parse(localStorage.getItem(POPUPS_SEEN_KEY) ?? "[]") as unknown[]).filter((k): k is string => typeof k === "string" && k !== id);
    localStorage.setItem(POPUPS_SEEN_KEY, JSON.stringify([...list, id].slice(-KEEP)));
  } catch {
    // private mode: it may show again next visit
  }
}

const PopupDialog = dynamic(() => import("./popup-dialog"));

/** Resolves when the trigger fires: after the delay, or once half the page is scrolled (a page too short to scroll uses the delay). */
function waitForTrigger(trigger: PopupView["trigger"], fire: () => void): () => void {
  const scrollable = () => document.documentElement.scrollHeight - window.innerHeight;
  if (trigger === "scroll" && scrollable() > 0) {
    const onScroll = () => {
      if (window.scrollY / scrollable() >= POPUP_SCROLL_SHARE) {
        window.removeEventListener("scroll", onScroll);
        fire();
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }
  const timer = window.setTimeout(fire, POPUP_DELAY_MS);
  return () => window.clearTimeout(timer);
}

export function PopupWatcher({ popup, t }: { popup: PopupView; t: PopupText }) {
  const pathname = usePathname();
  const allowed = popupAllowed(popup.audience, pathname);
  const [phase, setPhase] = useState<"waiting" | "fired" | "open" | "done">("waiting");

  // The trigger, once per page life, on an allowed screen, when not shown on this device before.
  useEffect(() => {
    if (phase !== "waiting" || !allowed || seen(popup.id)) return;
    return waitForTrigger(popup.trigger, () => setPhase("fired"));
  }, [phase, allowed, popup.id, popup.trigger]);

  // Fired: open once the cookie banner isn't waiting for an answer.
  useEffect(() => {
    if (phase !== "fired") return;
    const tryOpen = () => {
      if (consentBannerOpen()) return;
      markSeen(popup.id);
      setPhase("open");
    };
    tryOpen();
    return subscribeConsent(tryOpen);
  }, [phase, popup.id]);

  if (phase !== "open" || !allowed) return null;
  return <PopupDialog popup={popup} t={t} onClose={() => setPhase("done")} />;
}
