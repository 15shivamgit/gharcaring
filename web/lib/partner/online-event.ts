/*
 * The partner's online state, in the browser (P4-T06). The Online switch announces a saved
 * change; the location sender starts or stops on it, and announces `false` when the server says
 * they are offline (e.g. the stale job ran), which flips the switch. A plain window event, so
 * the two components don't need a shared parent.
 */

const ONLINE_EVENT = "gharcare:partner-online";

export function announceOnline(isOnline: boolean): void {
  window.dispatchEvent(new CustomEvent<boolean>(ONLINE_EVENT, { detail: isOnline }));
}

/** Subscribe; returns the unsubscribe function (for a useEffect cleanup). */
export function onOnlineChange(listener: (isOnline: boolean) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<boolean>).detail);
  window.addEventListener(ONLINE_EVENT, handler);
  return () => window.removeEventListener(ONLINE_EVENT, handler);
}
