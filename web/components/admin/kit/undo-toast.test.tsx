import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { UNDO_MS, UndoToast } from "./undo-toast";

// AC-T02 (09 §5): "Done · Undo" for reversible actions.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("UndoToast", () => {
  it(`closes itself after ${UNDO_MS} ms, calling the latest onDone`, () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(<UndoToast message="Banner unpublished." undoLabel="Undo" onUndo={vi.fn()} onDone={first} />);
    expect(screen.getByRole("status")).toHaveTextContent("Banner unpublished.");
    rerender(<UndoToast message="Banner unpublished." undoLabel="Undo" onUndo={vi.fn()} onDone={latest} />);
    act(() => void vi.advanceTimersByTime(UNDO_MS - 1));
    expect(latest).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("Undo runs the undo and closes; the timer is cleared on unmount", () => {
    const onUndo = vi.fn();
    const onDone = vi.fn();
    const { unmount } = render(<UndoToast message="Done" undoLabel="Undo" onUndo={onUndo} onDone={onDone} duration={1000} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    unmount();
    act(() => void vi.advanceTimersByTime(5000));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
