import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVisiblePoller } from "./visible-poller";

// P5-T07: the admin live map's 30 s poll — visible only, no overlap.

function fakeDoc(state: "visible" | "hidden" = "visible") {
  const listeners = new Set<() => void>();
  return {
    visibilityState: state as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    set(next: "visible" | "hidden") {
      this.visibilityState = next;
      for (const fn of listeners) fn();
    },
    listeners,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createVisiblePoller", () => {
  it("runs at once and then every interval after each run ends; a failed run doesn't stop it", async () => {
    const doc = fakeDoc();
    const run = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const poller = createVisiblePoller({ run, everyMs: 30_000, doc: doc as unknown as Document });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    expect(doc.listeners.size).toBe(0);
  });

  it("pauses while hidden and runs at once on return; starting hidden waits", async () => {
    const doc = fakeDoc("hidden");
    const run = vi.fn().mockResolvedValue(undefined);
    createVisiblePoller({ run, everyMs: 30_000, doc: doc as unknown as Document });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).not.toHaveBeenCalled();
    doc.set("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    doc.set("hidden");
    await vi.advanceTimersByTimeAsync(90_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("never overlaps: `now` during a run is ignored; `now` between runs polls at once; a run ending after stop schedules nothing", async () => {
    const doc = fakeDoc();
    let finish = () => undefined as void;
    const run = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const poller = createVisiblePoller({ run, everyMs: 30_000, doc: doc as unknown as Document });
    poller.now();
    doc.set("visible");
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    poller.now();
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
    finish();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    poller.now();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("a run that ends while hidden waits for the return", async () => {
    const doc = fakeDoc();
    let finish = () => undefined as void;
    const run = vi.fn(() => new Promise<void>((r) => (finish = r)));
    createVisiblePoller({ run, everyMs: 30_000, doc: doc as unknown as Document });
    doc.visibilityState = "hidden"; // hidden without the event reaching us yet
    finish();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("the gap can change between runs, and `immediate: false` waits one gap first (P9-T11)", async () => {
    const doc = fakeDoc();
    let gap = 4000;
    const run = vi.fn().mockResolvedValue(undefined);
    const poller = createVisiblePoller({ run, everyMs: () => gap, doc: doc as unknown as Document, immediate: false });
    await vi.advanceTimersByTimeAsync(3999);
    expect(run).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    gap = 15_000;
    await vi.advanceTimersByTimeAsync(4000);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(3);
    poller.stop();
  });

  it("`immediate: false` while hidden waits for the return", async () => {
    const doc = fakeDoc("hidden");
    const run = vi.fn().mockResolvedValue(undefined);
    createVisiblePoller({ run, everyMs: 1000, doc: doc as unknown as Document, immediate: false });
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(0);
    doc.set("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
