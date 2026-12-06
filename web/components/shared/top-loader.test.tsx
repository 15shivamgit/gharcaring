import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { FINISH_MS, SHOW_DELAY_MS } from "@/lib/navigation/top-loader";
import { TopLoader } from "./top-loader";

// P6-T12: the top loader on the page — link taps start it, the router's history write ends it.

const bar = () => screen.queryByTestId("top-loader");
const fill = () => bar()!.firstElementChild as HTMLElement;
// Absolute links to this (jsdom) site: the same as the app's own links, and plain <a> on purpose.
const to = (path: string) => `${window.location.origin}${path}`;
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

function page() {
  return render(
    <>
      <TopLoader />
      <a href={to("/en/app/profile")}>
        <span>Profile</span>
      </a>
      <a href={to("/en/app/profile")} target="_blank">
        New tab
      </a>
      <a href="#here">Jump</a>
    </>,
  );
}
const tap = (name: string) => act(() => void screen.getByText(name).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom would try to load the link; a router (Next's <Link>) cancels the default the same way.
  document.addEventListener("click", cancel);
});
afterEach(() => {
  document.removeEventListener("click", cancel);
  vi.useRealTimers();
});
function cancel(event: Event) {
  event.preventDefault();
}

describe("TopLoader", () => {
  it("a tap on a link (or something inside it) starts it; the router's push finishes it", async () => {
    page();
    tap("Profile");
    expect(bar()).toBeNull();
    await wait(SHOW_DELAY_MS);
    expect(bar()).toHaveAttribute("aria-hidden", "true");
    expect(fill().style.width).toBe("8%");

    act(() => window.history.pushState({}, "", "/en/app/profile"));
    expect(window.location.pathname).toBe("/en/app/profile"); // the real push still happens
    expect(fill().style.width).toBe("100%");
    expect(fill()).toHaveClass("opacity-0");
    await wait(FINISH_MS);
    expect(bar()).toBeNull();
    window.history.replaceState({}, "", "/");
  });

  it("replace and back/forward finish it too", async () => {
    page();
    tap("Profile");
    await wait(SHOW_DELAY_MS);
    act(() => window.history.replaceState({}, "", "/"));
    expect(fill().style.width).toBe("100%");
    await wait(FINISH_MS);

    tap("Profile");
    await wait(SHOW_DELAY_MS);
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(fill().style.width).toBe("100%");
  });

  it("not for new tabs, # jumps, or clicks outside links", async () => {
    page();
    tap("New tab");
    tap("Jump");
    act(() => void document.body.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    act(() => void document.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await wait(SHOW_DELAY_MS * 2);
    expect(bar()).toBeNull();
  });

  it("unmounted: history is the browser's own again and taps do nothing", async () => {
    const before = window.history.pushState;
    const view = page();
    expect(window.history.pushState).not.toBe(before);
    view.unmount();
    expect(window.history.pushState).toBe(before);
    render(<a href={to("/en/app")}>Home</a>);
    tap("Home");
    await wait(SHOW_DELAY_MS);
    expect(bar()).toBeNull();
  });
});
