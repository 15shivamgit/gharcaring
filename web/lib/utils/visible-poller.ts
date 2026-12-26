/*
 * A poll that runs only while the page is visible (07 §6: polling, never while hidden): at once,
 * then every `everyMs` after the last run ends; paused while hidden; at once on return. Runs never
 * overlap. Used by the admin live map (P5-T07) and the chat (P9-T11: `everyMs` as a function, so the
 * gap can grow after a quiet minute; `immediate: false` waits one gap first).
 */

type VisibilitySource = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

export function createVisiblePoller({
  run,
  everyMs,
  doc,
  immediate = true,
}: {
  run: () => Promise<unknown>;
  everyMs: number | (() => number);
  doc: VisibilitySource;
  immediate?: boolean;
}): { stop: () => void; now: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  const visible = () => doc.visibilityState === "visible";
  const gap = () => (typeof everyMs === "function" ? everyMs() : everyMs);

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
    if (!stopped && visible()) timer = setTimeout(tick, gap());
  }

  function onVisibility() {
    if (visible()) void tick();
    else clear();
  }

  doc.addEventListener("visibilitychange", onVisibility);
  if (visible()) {
    if (immediate) void tick();
    else timer = setTimeout(tick, gap());
  }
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
