/*
 * A poll that runs only while the page is visible (07 §6: polling, never while hidden): at once,
 * then every `everyMs` after the last run ends; paused while hidden; at once on return. Runs never
 * overlap. Used by the admin live map (P5-T07).
 */

type VisibilitySource = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

export function createVisiblePoller({ run, everyMs, doc }: { run: () => Promise<unknown>; everyMs: number; doc: VisibilitySource }): { stop: () => void; now: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  const visible = () => doc.visibilityState === "visible";

  function clear() {
    clearTimeout(timer);
    timer = undefined;
  }

  async function tick() {
    if (stopped || running) return;
    running = true;
    clear();
    await run().catch(() => undefined);
    running = false;
    if (!stopped && visible()) timer = setTimeout(tick, everyMs);
  }

  function onVisibility() {
    if (visible()) void tick();
    else clear();
  }

  doc.addEventListener("visibilitychange", onVisibility);
  if (visible()) void tick();
  return {
    stop() {
      stopped = true;
      clear();
      doc.removeEventListener("visibilitychange", onVisibility);
    },
    /** Poll now (e.g. a filter changed), unless one is already running. */
    now: () => void tick(),
  };
}
