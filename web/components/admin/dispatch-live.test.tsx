import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { Countdown, DispatchSound, SOUND_KEY, UpdatedAgo, Waited } from "./dispatch-live";

// AC-T04 (09 §6.1): the dispatch queue's timers and the Sound switch.

const dq = en.admin.dq;

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("timers", () => {
  it("Waited counts up from the server's figure", () => {
    render(<Waited ms={4 * 60_000 + 30_000} label={dq.waited} t={en.admin.dash} />);
    expect(screen.getByText("Waiting 4 min")).toBeInTheDocument();
    tick(31_000);
    expect(screen.getByText("Waiting 5 min")).toBeInTheDocument();
  });

  it("Countdown goes down each second and ends", () => {
    render(<Countdown ms={62_000} label={dq.timeLeft} ended={dq.ending} />);
    expect(screen.getByText("1:02 left")).toBeInTheDocument();
    tick(3_000);
    expect(screen.getByText("0:59 left")).toBeInTheDocument();
    tick(60_000);
    expect(screen.getByText(dq.ending)).toBeInTheDocument();
  });

  it("UpdatedAgo counts seconds since the render; timers stop when unmounted", () => {
    const { unmount } = render(<UpdatedAgo label={dq.updated} />);
    expect(screen.getByText("Updated 0 s ago")).toBeInTheDocument();
    tick(4_000);
    expect(screen.getByText("Updated 4 s ago")).toBeInTheDocument();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

/** A fake Web Audio context that counts the beeps' oscillators. */
function fakeAudio() {
  const started: number[] = [];
  class FakeContext {
    currentTime = 0;
    destination = {};
    resume = vi.fn(async () => undefined);
    createOscillator() {
      const node = { frequency: { value: 0 }, connect: (next: unknown) => next, start: () => started.push(node.frequency.value), stop: vi.fn() };
      return node;
    }
    createGain() {
      return { gain: { value: 0 }, connect: (next: unknown) => next };
    }
  }
  return { FakeContext, started };
}

describe("DispatchSound", () => {
  it("off by default: no beep for new bookings", () => {
    const { FakeContext, started } = fakeAudio();
    vi.stubGlobal("AudioContext", FakeContext);
    const { rerender } = render(<DispatchSound ids={["a"]} label={dq.sound} />);
    expect(screen.getByRole("button", { name: dq.sound })).toHaveAttribute("aria-pressed", "false");
    rerender(<DispatchSound ids={["a", "b"]} label={dq.sound} />);
    expect(started).toEqual([]);
  });

  it("switching on beeps once and is kept; then a new id beeps, the same or fewer ids don't", () => {
    const { FakeContext, started } = fakeAudio();
    vi.stubGlobal("AudioContext", FakeContext);
    const { rerender } = render(<DispatchSound ids={["a"]} label={dq.sound} />);
    fireEvent.click(screen.getByRole("button", { name: dq.sound }));
    expect(screen.getByRole("button", { name: dq.sound })).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(SOUND_KEY)).toBe("true");
    expect(started).toEqual([880, 660]);

    rerender(<DispatchSound ids={["a"]} label={dq.sound} />);
    rerender(<DispatchSound ids={[]} label={dq.sound} />);
    expect(started).toHaveLength(2);
    rerender(<DispatchSound ids={["c"]} label={dq.sound} />);
    expect(started).toHaveLength(4);

    fireEvent.click(screen.getByRole("button", { name: dq.sound }));
    expect(window.localStorage.getItem(SOUND_KEY)).toBe("false");
    expect(started).toHaveLength(4);
  });

  it("already on from before: the first render doesn't beep; the old webkit name works; no Web Audio is fine", () => {
    window.localStorage.setItem(SOUND_KEY, "true");
    const { FakeContext, started } = fakeAudio();
    vi.stubGlobal("AudioContext", undefined);
    vi.stubGlobal("webkitAudioContext", FakeContext);
    const { rerender, unmount } = render(<DispatchSound ids={["a"]} label={dq.sound} />);
    expect(started).toEqual([]);
    rerender(<DispatchSound ids={["a", "b"]} label={dq.sound} />);
    expect(started).toHaveLength(2);
    unmount();

    vi.stubGlobal("webkitAudioContext", undefined);
    const again = render(<DispatchSound ids={["a"]} label={dq.sound} />);
    again.rerender(<DispatchSound ids={["z"]} label={dq.sound} />);
    fireEvent.click(screen.getByRole("button", { name: dq.sound }));
    fireEvent.click(screen.getByRole("button", { name: dq.sound }));
    expect(started).toHaveLength(2);
  });
});
