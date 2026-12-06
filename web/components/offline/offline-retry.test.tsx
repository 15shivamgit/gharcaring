import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { OfflineRetry } from "./offline-retry";

// P6-T08: "Try again" reloads the page that was asked for; on /offline itself it opens home.

const nav = vi.hoisted(() => ({ onOfflinePage: vi.fn(() => false), reloadPage: vi.fn(), openPage: vi.fn() }));
vi.mock("./page-nav", () => nav);

beforeEach(() => {
  vi.clearAllMocks();
  nav.onOfflinePage.mockReturnValue(false);
});

const show = () => render(<OfflineRetry label="Try again" homeHref="/en" />);

describe("OfflineRetry", () => {
  it("a link to home without JavaScript; a tap reloads the page the offline page stands in for", () => {
    show();
    const link = screen.getByRole("link", { name: "Try again" });
    expect(link).toHaveAttribute("href", "/en");
    fireEvent.click(link);
    expect(nav.reloadPage).toHaveBeenCalledTimes(1);
    expect(nav.openPage).not.toHaveBeenCalled();
  });

  it("on /offline itself a tap opens home", () => {
    nav.onOfflinePage.mockReturnValue(true);
    show();
    fireEvent.click(screen.getByRole("link", { name: "Try again" }));
    expect(nav.openPage).toHaveBeenCalledWith("/en");
    expect(nav.reloadPage).not.toHaveBeenCalled();
  });

  it("does the same by itself when the connection is back, until it goes away", () => {
    const { unmount } = show();
    act(() => void window.dispatchEvent(new Event("online")));
    expect(nav.reloadPage).toHaveBeenCalledTimes(1);
    unmount();
    window.dispatchEvent(new Event("online"));
    expect(nav.reloadPage).toHaveBeenCalledTimes(1);
  });
});
