import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FINISH_MS, GIVE_UP_MS, SHOW_DELAY_MS, TRICKLE_MAX, TRICKLE_MS, createTopLoader, isNavigationClick } from "./top-loader";

// P6-T12: which link taps start the top loader, and how the bar moves.

const here = { href: "https://gharcare.example/en/app/bookings?tab=past#top", origin: "https://gharcare.example" };
const click = (over: Partial<MouseEvent> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over });
const link = (href: string, { target = "", download = false } = {}) => ({ href, target, hasAttribute: (name: string) => name === "download" && download });

describe("isNavigationClick", () => {
  it.each([
    ["another page", "/en/app"],
    ["the same page with another query", "/en/app/bookings"],
    ["an absolute link to this site", "https://gharcare.example/en/app/profile"],
    ["target=_self", "/en/app", "_self"],
  ])("yes: %s", (_name, href, target = "") => {
    expect(isNavigationClick(click(), link(href, { target }), here)).toBe(true);
  });

  it.each([
    ["the page you are on", "/en/app/bookings?tab=past"],
    ["a # jump on it", "/en/app/bookings?tab=past#list"],
    ["another site", "https://maps.google.com/?q=1"],
    ["a phone number", "tel:+919999999999"],
    ["a file from the API", "/api/files/abc"],
    ["a broken link", "http://["],
  ])("no: %s", (_name, href) => {
    expect(isNavigationClick(click(), link(href), here)).toBe(false);
  });

  it("no: new tabs, downloads, other buttons and modifier keys", () => {
    expect(isNavigationClick(click(), link("/en/app", { target: "_blank" }), here)).toBe(false);
    expect(isNavigationClick(click(), link("/en/app", { download: true }), here)).toBe(false);
    for (const over of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }]) {
      expect(isNavigationClick(click(over), link("/en/app"), here)).toBe(false);
    }
  });
});

describe("createTopLoader", () => {
  let seen: (number | null)[];
  let loader: ReturnType<typeof createTopLoader>;
  const last = () => seen.at(-1);

  beforeEach(() => {
    vi.useFakeTimers();
    seen = [];
    loader = createTopLoader((v) => seen.push(v));
  });
  afterEach(() => {
    loader.dispose();
    vi.useRealTimers();
  });

  it("a quick change shows nothing", () => {
    loader.start();
    expect(loader.isRunning()).toBe(true);
    vi.advanceTimersByTime(SHOW_DELAY_MS - 1);
    loader.done();
    vi.advanceTimersByTime(GIVE_UP_MS);
    expect(seen).toEqual([]);
    expect(loader.isRunning()).toBe(false);
  });

  it("a slow one: shows after the delay, creeps forward but never to the end, then fills and goes", () => {
    loader.start();
    loader.start(); // a second tap while running changes nothing
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    expect(last()).toBe(0.08);
    vi.advanceTimersByTime(TRICKLE_MS * 3);
    const values = seen.slice() as number[];
    expect(values).toHaveLength(4);
    expect(values.every((v, i) => i === 0 || v > values[i - 1]!)).toBe(true);
    vi.advanceTimersByTime(TRICKLE_MS * 25); // still inside the 10 s
    expect(last()).toBeLessThanOrEqual(TRICKLE_MAX);
    expect(last()).toBeGreaterThan(0.85);

    loader.done();
    expect(last()).toBe(1);
    vi.advanceTimersByTime(FINISH_MS);
    expect(last()).toBeNull();
    loader.done(); // a second "done" changes nothing
    expect(last()).toBeNull();
  });

  it("gives up after 10 s", () => {
    loader.start();
    vi.advanceTimersByTime(GIVE_UP_MS);
    expect(last()).toBe(1);
    expect(loader.isRunning()).toBe(false);
    vi.advanceTimersByTime(FINISH_MS);
    expect(last()).toBeNull();
  });

  it("a new tap while the last bar fades starts afresh", () => {
    loader.start();
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    loader.done();
    expect(last()).toBe(1);
    loader.start();
    expect(last()).toBeNull();
    vi.advanceTimersByTime(SHOW_DELAY_MS);
    expect(last()).toBe(0.08);
    vi.advanceTimersByTime(FINISH_MS); // the old fade's timer is gone: still showing
    expect(last()).toBe(0.08);
  });
});
