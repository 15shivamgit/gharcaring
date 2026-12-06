/*
 * The top navigation loader (P6-T12, guides/03 §6). No React here, so it is unit-tested with fake
 * timers; components/shared/top-loader.tsx wires it to the page.
 */

/** A page change quicker than this shows no bar at all (no flash on instant moves). */
export const SHOW_DELAY_MS = 150;
/** How often the bar creeps forward while waiting. */
export const TRICKLE_MS = 300;
/** It never reaches the end by itself. */
export const TRICKLE_MAX = 0.9;
/** After "done": full width this long, then gone. */
export const FINISH_MS = 250;
/** A change that never finishes (cancelled tap, lost network): give up. */
export const GIVE_UP_MS = 10_000;

type ClickLike = Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;
type AnchorLike = { href: string; target: string; hasAttribute(name: string): boolean };
type Here = { href: string; origin: string };

/**
 * Whether a click on this link starts a page change in this tab: a plain left click on a link
 * to another page of this site. Not new tabs, downloads, `/api/` files, other sites (or tel: /
 * mailto:), a `#` jump on the same page, or the page you are on.
 */
export function isNavigationClick(event: ClickLike, anchor: AnchorLike, here: Here): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return false;
  let to: URL;
  try {
    to = new URL(anchor.href, here.href);
  } catch {
    return false;
  }
  const from = new URL(here.href);
  if (to.origin !== here.origin || to.pathname.startsWith("/api/")) return false;
  return to.pathname !== from.pathname || to.search !== from.search;
}

/**
 * The bar's progress: null (hidden) or 0–1. `start()` shows it after the delay and creeps it
 * forward; `done()` fills it and hides it shortly after (or cancels it if it never showed).
 */
export function createTopLoader(onChange: (value: number | null) => void) {
  let value: number | null = null;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let trickleTimer: ReturnType<typeof setInterval> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
  let running = false;

  const set = (next: number | null) => {
    value = next;
    onChange(next);
  };
  const stopTimers = () => {
    clearTimeout(showTimer);
    clearInterval(trickleTimer);
    clearTimeout(hideTimer);
    clearTimeout(giveUpTimer);
  };

  function start() {
    if (running) return;
    stopTimers();
    running = true;
    if (value !== null) set(null); // a fade from the last change still showing
    showTimer = setTimeout(() => {
      set(0.08);
      trickleTimer = setInterval(() => set(Math.min(TRICKLE_MAX, value! + (TRICKLE_MAX - value!) * 0.15)), TRICKLE_MS);
    }, SHOW_DELAY_MS);
    giveUpTimer = setTimeout(done, GIVE_UP_MS);
  }

  function done() {
    if (!running) return;
    running = false;
    stopTimers();
    if (value === null) return; // finished before it showed
    set(1);
    hideTimer = setTimeout(() => set(null), FINISH_MS);
  }

  return { start, done, dispose: stopTimers, isRunning: () => running };
}
