import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { HeroSlides, type SlideLabels } from "./hero-slides";
import { SLIDE_INTERVAL_MS, SLIDE_MOBILE_MAX_PX, type SlideView } from "@/lib/cms/hero-slides";

// AC-T18 (09 §7.3): the home hero's slides — first image eager for LCP, controls, autoplay rules.

const t: SlideLabels = { label: "Highlights", slide: "{n} of {total}", previous: "Previous slide", next: "Next slide", pause: "Pause slides", play: "Play slides", goTo: "Show slide {n}" };

const slide = (id: string, extra: Partial<SlideView> = {}): SlideView => ({
  id,
  title: `Title ${id}`,
  subtitle: "",
  cta: `Book ${id}`,
  href: "/en#services",
  external: false,
  desktop: { id: `d-${id}`, width: 1200, height: 800, alt: `Alt ${id}` },
  mobile: null,
  ...extra,
});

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

const visibleTitle = () => screen.getAllByRole("heading", { level: 2 }).filter((h) => !h.closest("[hidden]")).map((h) => h.textContent);
const tick = () => act(() => void vi.advanceTimersByTime(SLIDE_INTERVAL_MS));

describe("HeroSlides", () => {
  it("one slide: the page heading, its image eager with a phone source, an outside link, no controls", () => {
    render(
      <HeroSlides
        slides={[slide("a", { subtitle: "Same day", external: true, href: "https://example.org/x", mobile: { id: "m-a", width: 600, height: 800, alt: "Phone" } })]}
        heading="Home appliance repair"
        t={t}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Home appliance repair");
    const img = screen.getByRole("img", { name: "Alt a" });
    expect(img).toHaveAttribute("src", "/api/files/d-a");
    expect(img).toHaveAttribute("loading", "eager");
    expect(img).toHaveAttribute("fetchpriority", "high");
    const source = document.querySelector("source")!;
    expect(source).toHaveAttribute("media", `(max-width: ${SLIDE_MOBILE_MAX_PX}px)`);
    expect(source).toHaveAttribute("srcset", "/api/files/m-a");
    expect(screen.getByText("Same day")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Book a" })).toHaveAttribute("target", "_blank");
    expect(screen.queryByRole("button")).toBeNull();
    tick();
    expect(visibleTitle()).toEqual(["Title a"]);
  });

  it("many slides: later images lazy; next, previous and dots; autoplay every 7 s", () => {
    render(<HeroSlides slides={[slide("a"), slide("b"), slide("c")]} heading="H" t={t} />);
    const b = document.querySelector('[data-slide="b"] img')!;
    expect(b).toHaveAttribute("loading", "lazy");
    expect(b).toHaveAttribute("fetchpriority", "low");
    expect(screen.getByRole("link", { name: "Book a" })).toHaveAttribute("href", "/en#services");
    expect(screen.getByRole("group", { name: "1 of 3" })).not.toHaveAttribute("hidden");
    expect(visibleTitle()).toEqual(["Title a"]);
    tick();
    expect(visibleTitle()).toEqual(["Title b"]);
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(visibleTitle()).toEqual(["Title c"]);
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(visibleTitle()).toEqual(["Title a"]);
    fireEvent.click(screen.getByRole("button", { name: "Previous slide" }));
    expect(visibleTitle()).toEqual(["Title c"]);
    fireEvent.click(screen.getByRole("button", { name: "Show slide 2" }));
    expect(visibleTitle()).toEqual(["Title b"]);
    expect(screen.getByRole("button", { name: "Show slide 2" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "Show slide 1" })).not.toHaveAttribute("aria-current");
  });

  it("Pause stops it, Play starts it; pointer or focus inside holds it", () => {
    render(<HeroSlides slides={[slide("a"), slide("b")]} heading="H" t={t} />);
    const section = screen.getByTestId("hero-slides");
    fireEvent.click(screen.getByRole("button", { name: "Pause slides" }));
    tick();
    expect(visibleTitle()).toEqual(["Title a"]);
    fireEvent.click(screen.getByRole("button", { name: "Play slides" }));
    fireEvent.mouseEnter(section);
    tick();
    expect(visibleTitle()).toEqual(["Title a"]);
    fireEvent.mouseLeave(section);
    tick();
    expect(visibleTitle()).toEqual(["Title b"]);

    const next = screen.getByRole("button", { name: "Next slide" });
    fireEvent.focus(next);
    fireEvent.blur(next, { relatedTarget: screen.getByRole("button", { name: "Previous slide" }) });
    tick();
    expect(visibleTitle()).toEqual(["Title b"]);
    fireEvent.blur(next, { relatedTarget: null });
    tick();
    expect(visibleTitle()).toEqual(["Title a"]);
  });

  it("the server HTML has every slide, the first one showing, and never autoplays", () => {
    const html = renderToString(<HeroSlides slides={[slide("a"), slide("b")]} heading="H" t={t} />);
    expect(html).toContain('aria-label="Play slides"');
    expect(html).toContain("Title b");
    expect(html.match(/hidden=""/g)).toHaveLength(1);
  });

  it("reduced motion: no autoplay until Play; it follows the setting live", () => {
    reduced = true;
    render(<HeroSlides slides={[slide("a"), slide("b")]} heading="H" t={t} />);
    expect(screen.getByRole("button", { name: "Play slides" })).toBeInTheDocument();
    tick();
    expect(visibleTitle()).toEqual(["Title a"]);
    act(() => {
      reduced = false;
      for (const fn of listeners) fn();
    });
    expect(screen.getByRole("button", { name: "Pause slides" })).toBeInTheDocument();
    act(() => {
      reduced = true;
      for (const fn of listeners) fn();
    });
    fireEvent.click(screen.getByRole("button", { name: "Play slides" }));
    tick();
    expect(visibleTitle()).toEqual(["Title b"]);
  });
});
