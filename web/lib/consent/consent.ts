import type { TrackingIds } from "@/lib/cms/site-settings";

/*
 * Cookie consent for the tracking tags (AC-T22, 09 §7.13). The answer stays on this device
 * (localStorage) with the kinds of tag it was given for; a new kind asks again. Until "Accept",
 * no third-party script loads. A tiny shared store also tells popups whether the cookie banner is
 * waiting for an answer (they wait for it).
 */

export const CONSENT_KEY = "gc-consent";
export type TagKind = "ga4" | "ads" | "pixel";
export type ConsentChoice = "granted" | "denied";

/** The kinds of tag in use, in a fixed order. */
export function tagKinds(ids: TrackingIds): TagKind[] {
  const kinds: TagKind[] = [];
  if (ids.ga4) kinds.push("ga4");
  if (ids.googleAds) kinds.push("ads");
  if (ids.metaPixel) kinds.push("pixel");
  return kinds;
}

/** A stored answer that covers every kind in use, or null (ask). */
export function parseConsent(raw: string | null, kinds: readonly TagKind[]): ConsentChoice | null {
  try {
    const value = JSON.parse(raw ?? "null") as { choice?: unknown; kinds?: unknown } | null;
    if (!value || (value.choice !== "granted" && value.choice !== "denied") || !Array.isArray(value.kinds)) return null;
    const given = value.kinds as unknown[];
    return kinds.every((k) => given.includes(k)) ? value.choice : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let reopened = false;
let bannerOpen = false;
const notify = () => {
  for (const l of listeners) l();
};

export function subscribeConsent(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readRaw(): string | null {
  try {
    return localStorage.getItem(CONSENT_KEY);
  } catch {
    return null;
  }
}

/** The store's snapshot: the stored answer and whether "Cookie choices" re-opened the banner. */
export const consentSnapshot = () => `${reopened ? "1" : "0"}${readRaw() ?? ""}`;
export const readConsentSnapshot = (snapshot: string) => ({ reopened: snapshot.startsWith("1"), raw: snapshot.slice(1) || null });

export function saveConsent(choice: ConsentChoice, kinds: readonly TagKind[]): void {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ choice, kinds, at: new Date().toISOString() }));
  } catch {
    // private mode: asked again next visit
  }
  reopened = false;
  notify();
}

/** The footer's "Cookie choices": show the banner again. */
export function reopenConsent(): void {
  reopened = true;
  notify();
}

/** Set by the cookie banner while it is on screen; popups wait until it is answered. */
export function setConsentBannerOpen(open: boolean): void {
  if (bannerOpen === open) return;
  bannerOpen = open;
  notify();
}
export const consentBannerOpen = () => bannerOpen;
