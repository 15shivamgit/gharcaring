import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import type { BannerView } from "@/lib/cms/banners";
import { BannerBox, BannerStrip } from "./banner-strip";

// AC-T13 (09 §7.3): one banner at a time, × hides it on this device until it changes, a tap on
// its link is counted.

const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/analytics/track", () => analytics);

const t = en.banners;
const KEY = "gc-banners-dismissed";

const view = (over: Partial<BannerView> = {}): BannerView => ({
  id: "01934567-0000-7000-8000-000000000001",
  key: "b1:1",
  placement: "app_home",
  style: "offer",
  message: "Winter offer: geyser service at ₹149",
  href: "/en/services/geyser-repair",
  external: false,
  cities: [],
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  analytics.track.mockClear();
});

describe("BannerStrip", () => {
  it("shows the first candidate as a link and counts a tap", () => {
    const { unmount } = render(<BannerStrip banners={[view(), view({ id: "b2", key: "b2:1", message: "Second" })]} variant="card" lang="en" t={t} />);
    const banner = screen.getByRole("region", { name: t.label });
    expect(banner).toHaveAttribute("data-style", "offer");
    expect(banner).toHaveAttribute("data-placement", "app_home");
    expect(screen.queryByText("Second")).toBeNull();
    const link = screen.getByRole("link", { name: /Winter offer/ });
    expect(link).toHaveAttribute("href", "/en/services/geyser-repair");
    expect(link).not.toHaveAttribute("target");
    fireEvent.click(link);
    expect(analytics.track).toHaveBeenCalledWith("banner_clicked", { banner: "01934567-0000-7000-8000-000000000001", surface: "app_home" });
    unmount();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("× hides it on this device and the next one shows; an edited banner shows again", () => {
    const { rerender } = render(<BannerStrip banners={[view(), view({ id: "b2", key: "b2:1", message: "Second", href: null, style: "info" })]} variant="strip" lang="en" t={t} />);
    fireEvent.click(screen.getByRole("button", { name: t.dismiss }));
    expect(screen.queryByText(/Winter offer/)).toBeNull();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull(); // no link: plain text
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(["b1:1"]);

    fireEvent.click(screen.getByRole("button", { name: t.dismiss }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(["b1:1", "b2:1"]);

    rerender(<BannerStrip banners={[view({ key: "b1:2" })]} variant="strip" lang="en" t={t} />);
    expect(screen.getByText(/Winter offer/)).toBeInTheDocument();
  });

  it("an outside link opens in a new tab; a warning has its own look", () => {
    render(<BannerStrip banners={[view({ href: "https://example.org", external: true, style: "warning" })]} variant="card" lang="hi" t={t} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    fireEvent.click(link);
    expect(analytics.track).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("region")).toHaveAttribute("data-style", "warning");
  });

  it("follows other tabs, keeps the last 50, and survives a broken or blocked storage", () => {
    localStorage.setItem(KEY, JSON.stringify(Array.from({ length: 50 }, (_, i) => `old:${i}`).concat(["b1:1"])));
    render(<BannerStrip banners={[view(), view({ id: "b2", key: "b2:1", message: "Second" })]} variant="card" lang="en" t={t} />);
    expect(screen.getByText("Second")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t.dismiss }));
    const kept = JSON.parse(localStorage.getItem(KEY)!) as string[];
    expect(kept).toHaveLength(50);
    expect(kept.at(-1)).toBe("b2:1");

    // Another tab un-hides everything.
    act(() => {
      localStorage.setItem(KEY, "not json");
      window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    });
    expect(screen.getByText(/Winter offer/)).toBeInTheDocument();
    // Dismissing over a broken value starts a new list (the broken one can't be read).
    fireEvent.click(screen.getByRole("button", { name: t.dismiss }));
    expect(screen.getByText(/Winter offer/)).toBeInTheDocument();

    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: KEY })));
    fireEvent.click(screen.getByRole("button", { name: t.dismiss }));
    expect(screen.getByText(/Winter offer/)).toBeInTheDocument();
    get.mockRestore();
    set.mockRestore();
  });
});

describe("server render", () => {
  it("has the first candidate in the HTML (a dismissed one is swapped after hydration)", () => {
    localStorage.setItem(KEY, JSON.stringify(["b1:1"]));
    const html = renderToString(<BannerStrip banners={[view(), view({ id: "b2", key: "b2:1", message: "Second" })]} variant="card" lang="en" t={t} />);
    expect(html).toContain("Winter offer");
    expect(html).not.toContain("Second");
  });
});

describe("BannerBox preview", () => {
  it("shows the look and the arrow, but no link, no × and no counting", () => {
    render(<BannerBox banner={view()} variant="card" lang="en" t={t} preview />);
    expect(screen.getByTestId("banner-preview")).toHaveTextContent("Winter offer");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
