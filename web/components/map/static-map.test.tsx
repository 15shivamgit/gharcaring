import { afterEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { StaticMap } from "./static-map";

// P4-T09 (05 §4): the pin on a small static map.

const PIN = { lat: 25.4182, lng: 86.1272 };
const props = { pin: PIN, alt: "Map with the pin", failed: "The map couldn't load." };

afterEach(() => document.documentElement.classList.remove("dark"));

describe("StaticMap", () => {
  it("server HTML: the fixed box only, no image before the colour mode is known", () => {
    const html = renderToString(<StaticMap {...props} className="mt-2" />);
    expect(html).toContain("aspect-2/1");
    expect(html).toContain("mt-2");
    expect(html).not.toContain("<img");
  });

  it("shows our route's picture in the current mode, lazily, and switches with the mode", async () => {
    render(<StaticMap {...props} />);
    const img = screen.getByRole("img", { name: "Map with the pin" });
    expect(img).toHaveAttribute("loading", "lazy");
    expect(img).toHaveAttribute("width", "400");
    expect(img).toHaveAttribute("height", "200");
    expect(img.getAttribute("src")).toMatch(/^\/api\/maps\/static\?lat=25\.4182&lng=86\.1272&.*mode=light$/);
    await act(async () => document.documentElement.classList.add("dark"));
    expect(screen.getByRole("img").getAttribute("src")).toMatch(/mode=dark$/);
  });

  it("a failed picture leaves a note in the same box; another mode tries again", async () => {
    render(<StaticMap {...props} />);
    fireEvent.error(screen.getByRole("img"));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByTestId("static-map-failed")).toHaveTextContent("The map couldn't load.");
    expect(screen.getByTestId("static-map")).toContainElement(screen.getByTestId("static-map-failed"));
    await act(async () => document.documentElement.classList.add("dark"));
    expect(screen.getByRole("img").getAttribute("src")).toMatch(/mode=dark$/);
  });
});
