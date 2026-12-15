import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { ANNOUNCE_INTERVAL_MS, type AnnouncementLineView } from "@/lib/cms/announcement";
import { AnnouncementRotator, type AnnouncementText } from "./announcement-rotator";

// AC-T22 (09 §7.13): the bar's lines take turns without moving the page; Pause / Next.

const t: AnnouncementText = { label: "Announcements", pause: "Pause announcements", play: "Play announcements", next: "Next announcement" };
const lines: AnnouncementLineView[] = [
  { key: "a", text: "Free inspection this week", href: "/en/services/ac-repair", external: false },
  { key: "b", text: "Read our story", href: "https://example.com", external: true },
  { key: "derived-cities", text: "Now serving Begusarai", href: null, external: false },
];

let reduced = false;
const listeners = new Set<() => void>();
beforeEach(() => {
  reduced = false;
  listeners.clear();
  vi.useFakeTimers();
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      get matches() {
        return reduced;
      },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    })),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const shown = () =>
  screen
    .getAllByTestId("announcement-line")
    .filter((l) => l.dataset.shown === "true")
    .map((l) => l.textContent);
const tick = () => act(() => void vi.advanceTimersByTime(ANNOUNCE_INTERVAL_MS));

describe("AnnouncementRotator", () => {
  it("every line is in the server HTML, stacked; the first shows; no movement on the server", () => {
    const html = renderToString(<AnnouncementRotator lines={lines} t={t} />);
    for (const l of lines) expect(html).toContain(l.text);
    expect(html).toContain('aria-label="Next announcement"');
    expect(html.match(/invisible/g)).toHaveLength(2);
  });

  it("moves every 6 s, waits while hovered or focused, Pause / Play", () => {
    render(<AnnouncementRotator lines={lines} t={t} />);
    expect(shown()).toEqual(["Free inspection this week"]);
    const link = screen.getByRole("link", { name: "Free inspection this week" });
    expect(link).toHaveAttribute("href", "/en/services/ac-repair");
    expect(screen.getByText("Read our story").closest("a")).toHaveAttribute("tabindex", "-1");
    tick();
    expect(shown()).toEqual(["Read our story"]);
    expect(screen.getByText("Read our story").closest("a")).toHaveAttribute("target", "_blank");

    const bar = screen.getByTestId("announcement-bar");
    fireEvent.mouseEnter(bar);
    tick();
    expect(shown()).toEqual(["Read our story"]);
    fireEvent.mouseLeave(bar);
    tick();
    expect(shown()).toEqual(["Now serving Begusarai"]);

    fireEvent.focus(bar);
    tick();
    expect(shown()).toEqual(["Now serving Begusarai"]);
    fireEvent.blur(bar, { relatedTarget: screen.getByRole("button") });
    tick();
    expect(shown()).toEqual(["Now serving Begusarai"]);
    fireEvent.blur(bar, { relatedTarget: null });
    tick();
    expect(shown()).toEqual(["Free inspection this week"]);

    fireEvent.click(screen.getByRole("button", { name: t.pause }));
    tick();
    expect(shown()).toEqual(["Free inspection this week"]);
    fireEvent.click(screen.getByRole("button", { name: t.play }));
    tick();
    expect(shown()).toEqual(["Read our story"]);
  });

  it("reduced motion: never moves by itself; Next steps through", () => {
    reduced = true;
    render(<AnnouncementRotator lines={lines} t={t} />);
    tick();
    expect(shown()).toEqual(["Free inspection this week"]);
    expect(screen.queryByRole("button", { name: t.pause })).toBeNull();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: t.next }));
    expect(shown()).toEqual(["Free inspection this week"]);
    reduced = false;
    act(() => listeners.forEach((fn) => fn()));
    expect(screen.getByRole("button", { name: t.pause })).toBeInTheDocument();
  });

  it("one line: no controls", () => {
    render(<AnnouncementRotator lines={[lines[2]!]} t={t} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Now serving Begusarai")).toBeVisible();
  });
});
