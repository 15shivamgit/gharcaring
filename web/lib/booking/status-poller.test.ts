import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStatusPoller, shouldPoll, type PollResult, type StatusSnapshot } from "./status-poller";

/** A fake document: visibility we can flip, plus visibilitychange events. */
function fakeDoc(state: DocumentVisibilityState = "visible") {
  const target = new EventTarget();
  return {
    visibilityState: state,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    set(next: DocumentVisibilityState) {
      this.visibilityState = next;
      target.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

const snap = (status: StatusSnapshot["status"], updatedAt = "t0"): StatusSnapshot => ({ status, updatedAt });

function setup(initial: StatusSnapshot, answers: PollResult<StatusSnapshot>[], doc = fakeDoc()) {
  const fetchStatus = vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0]!));
  const onChange = vi.fn();
  const poller = createStatusPoller({ initial, fetchStatus, onChange, doc: doc as unknown as Document, intervalMs: 10_000 });
  return { fetchStatus, onChange, poller, doc };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("shouldPoll", () => {
  it("only for visible, non-final bookings", () => {
    expect(shouldPoll("pending", true)).toBe(true);
    expect(shouldPoll("on_the_way", true)).toBe(true);
    expect(shouldPoll("pending", false)).toBe(false);
    expect(shouldPoll("completed", true)).toBe(false);
    expect(shouldPoll("cancelled", true)).toBe(false);
  });
});

describe("createStatusPoller", () => {
  it("polls every 10 s and reports only real changes", async () => {
    const { fetchStatus, onChange, poller } = setup(snap("pending"), [snap("pending"), snap("assigned", "t1")]);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(fetchStatus).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled(); // same updatedAt
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onChange).toHaveBeenCalledWith(snap("assigned", "t1"));
    expect(poller.isPolling()).toBe(true);
    poller.stop();
  });

  it("never starts for a final booking", async () => {
    const { fetchStatus, poller } = setup(snap("cancelled"), [snap("cancelled")]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchStatus).not.toHaveBeenCalled();
    expect(poller.isPolling()).toBe(false);
  });

  it("stops after the booking becomes final", async () => {
    const { fetchStatus, onChange, poller } = setup(snap("on_the_way"), [snap("cancelled", "t1")]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onChange).toHaveBeenCalledWith(snap("cancelled", "t1"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(poller.isPolling()).toBe(false);
  });

  it("pauses while the tab is hidden and checks at once when it is shown again", async () => {
    const { fetchStatus, onChange, doc, poller } = setup(snap("pending"), [snap("assigned", "t1")]);
    doc.set("hidden");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchStatus).not.toHaveBeenCalled();
    expect(poller.isPolling()).toBe(false);
    doc.set("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(snap("assigned", "t1"));
    expect(poller.isPolling()).toBe(true);
    poller.stop();
  });

  it("doesn't start when opened in a hidden tab", async () => {
    const { fetchStatus } = setup(snap("pending"), [snap("pending")], fakeDoc("hidden"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchStatus).not.toHaveBeenCalled();
  });

  it("keeps going after a network error, stops for good on gone", async () => {
    const { fetchStatus, poller, doc } = setup(snap("pending"), [null, "gone"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(poller.isPolling()).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(poller.isPolling()).toBe(false);
    doc.set("hidden");
    doc.set("visible");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchStatus).toHaveBeenCalledTimes(2);
  });

  it("stop() ends polling", async () => {
    const { fetchStatus, poller } = setup(snap("pending"), [snap("pending")]);
    poller.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchStatus).not.toHaveBeenCalled();
  });
});
