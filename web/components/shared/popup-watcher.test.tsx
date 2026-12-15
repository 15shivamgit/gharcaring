import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { POPUP_DELAY_MS, type PopupView } from "@/lib/cms/popups";
import { setConsentBannerOpen } from "@/lib/consent/consent";

// AC-T22 (09 §7.12): the popup waits for its trigger, the cookie banner and an allowed screen,
// shows once per device, closes when the visitor leaves; its button is counted.

const nav = vi.hoisted(() => ({ pathname: "/en" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
const tracking = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/analytics/track", () => tracking);
// The overlay is its own chunk in the app; here it is loaded up front.
vi.mock("next/dynamic", async () => {
  const mod = await import("./popup-dialog");
  return {
    default: (load: () => Promise<unknown>) => {
      void load();
      return mod.default;
    },
  };
});
const { PopupWatcher, POPUPS_SEEN_KEY } = await import("./popup-watcher");

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

const popup = (over: Partial<PopupView> = {}): PopupView => ({
  id: "p1",
  audience: "visitors",
  cities: [],
  trigger: "delay",
  title: "Winter offer",
  body: "30-day warranty on geyser repairs",
  image: { src: "/api/files/img", width: 800, height: 400, alt: "A geyser" },
  cta: { label: "Book now", href: "/en/services/geyser-repair", external: false },
  ...over,
});
const t = { close: "Close" };

let scrollHeight = 0;
beforeEach(() => {
  nav.pathname = "/en";
  localStorage.clear();
  vi.clearAllMocks();
  vi.useFakeTimers();
  scrollHeight = 0;
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, get: () => scrollHeight });
  setConsentBannerOpen(false);
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms = POPUP_DELAY_MS) => act(() => void vi.advanceTimersByTime(ms));

describe("PopupWatcher", () => {
  it("delay: nothing on first paint, the overlay after 10 s; seen once on this device", () => {
    localStorage.setItem(POPUPS_SEEN_KEY, JSON.stringify(["p0", 7]));
    const { unmount } = render(<PopupWatcher popup={popup()} t={t} />);
    expect(screen.queryByTestId("popup")).toBeNull();
    wait(POPUP_DELAY_MS - 1);
    expect(screen.queryByTestId("popup")).toBeNull();
    wait(1);
    const dialog = screen.getByTestId("popup");
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByRole("heading", { name: "Winter offer" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "A geyser" })).toHaveAttribute("width", "800");
    expect(JSON.parse(localStorage.getItem(POPUPS_SEEN_KEY)!)).toEqual(["p0", "p1"]);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("popup")).toBeNull();
    unmount();

    render(<PopupWatcher popup={popup()} t={t} />);
    wait();
    expect(screen.queryByTestId("popup")).toBeNull();
  });

  it("the button is counted and closes it; a click outside closes it, inside doesn't", () => {
    render(<PopupWatcher popup={popup()} t={t} />);
    wait();
    fireEvent.click(screen.getByText("30-day warranty on geyser repairs"));
    expect(screen.getByTestId("popup")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Book now" }));
    expect(tracking.track).toHaveBeenCalledWith("popup_clicked", { popup: "p1", surface: "visitors" });
    expect(screen.queryByTestId("popup")).toBeNull();

    localStorage.clear();
    render(<PopupWatcher popup={popup({ id: "p2", image: null, cta: { label: "Read", href: "https://example.com", external: true } })} t={t} />);
    wait();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("link", { name: "Read" })).toHaveAttribute("target", "_blank");
    fireEvent.click(screen.getByTestId("popup"));
    expect(screen.queryByTestId("popup")).toBeNull();
  });

  it("scroll: after half the page; a page too short to scroll uses the delay", () => {
    scrollHeight = 3000;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 1000 });
    render(<PopupWatcher popup={popup({ trigger: "scroll", cta: null })} t={t} />);
    wait();
    expect(screen.queryByTestId("popup")).toBeNull();
    Object.defineProperty(window, "scrollY", { configurable: true, value: 600 });
    fireEvent.scroll(window);
    expect(screen.queryByTestId("popup")).toBeNull();
    Object.defineProperty(window, "scrollY", { configurable: true, value: 1000 });
    act(() => void fireEvent.scroll(window));
    expect(screen.getByTestId("popup")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.scroll(window);

    localStorage.clear();
    scrollHeight = 0;
    render(<PopupWatcher popup={popup({ id: "short", trigger: "scroll" })} t={t} />);
    wait();
    expect(screen.getAllByTestId("popup")).toHaveLength(2);
  });

  it("waits while the cookie banner asks", () => {
    setConsentBannerOpen(true);
    render(<PopupWatcher popup={popup()} t={t} />);
    wait();
    expect(screen.queryByTestId("popup")).toBeNull();
    expect(localStorage.getItem(POPUPS_SEEN_KEY)).toBeNull();
    act(() => setConsentBannerOpen(false));
    expect(screen.getByTestId("popup")).toBeInTheDocument();
  });

  it("never on a screen outside its audience's list; closes when the visitor moves there", () => {
    nav.pathname = "/en/login";
    const { rerender } = render(<PopupWatcher popup={popup()} t={t} />);
    wait();
    expect(screen.queryByTestId("popup")).toBeNull();
    nav.pathname = "/en/faq";
    rerender(<PopupWatcher popup={popup()} t={t} />);
    wait();
    expect(screen.getByTestId("popup")).toBeInTheDocument();
    nav.pathname = "/en/track/ABC123";
    rerender(<PopupWatcher popup={popup()} t={t} />);
    expect(screen.queryByTestId("popup")).toBeNull();

    nav.pathname = "/en/app/book/ac-repair";
    render(<PopupWatcher popup={popup({ id: "c1", audience: "customers" })} t={t} />);
    wait();
    expect(screen.queryByTestId("popup")).toBeNull();
  });

  it("no storage (private mode): it still shows, once in this page", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    render(<PopupWatcher popup={popup()} t={t} />);
    wait();
    expect(screen.getByTestId("popup")).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
