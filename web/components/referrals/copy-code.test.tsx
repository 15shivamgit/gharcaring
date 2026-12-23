import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CopyCode } from "./copy-code";

// P9-T02: "Copy" puts the code on the clipboard and says "Copied" for 2 s.

afterEach(() => vi.useRealTimers());

function withClipboard(writeText: (s: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

describe("CopyCode", () => {
  it("copies, says so, then goes back", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    withClipboard(writeText);
    render(<CopyCode code="REFABC234" copy="Copy" copied="Copied" />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy" })));
    expect(writeText).toHaveBeenCalledWith("REFABC234");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("a blocked clipboard changes nothing", async () => {
    withClipboard(async () => Promise.reject(new Error("denied")));
    render(<CopyCode code="REFABC234" copy="Copy" copied="Copied" />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy" })));
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });
});
