import { describe, expect, it } from "vitest";
import { directionsUrl, staticMapSrc } from "./links";
import { parseStaticMap } from "./requests";

// P4-T09 (05 §4): Google Maps directions and our static map image.

describe("directionsUrl", () => {
  it("goes to the pin's coordinates by two-wheeler", () => {
    const url = new URL(directionsUrl({ lat: 25.4182, lng: 86.1272 }));
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps/dir/");
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.searchParams.get("destination")).toBe("25.4182,86.1272");
    expect(url.searchParams.get("travelmode")).toBe("two-wheeler");
    expect(directionsUrl({ lat: 25.4182, lng: 86.1272 })).toContain("destination=25.4182%2C86.1272");
  });

  it("takes the written address when there is no pin, encoded", () => {
    const url = new URL(directionsUrl("Ward 12 & Co, Vishnupur, Begusarai 851101"));
    expect(url.searchParams.get("destination")).toBe("Ward 12 & Co, Vishnupur, Begusarai 851101");
    expect(url.search).not.toContain(" ");
  });
});

describe("staticMapSrc", () => {
  it("asks our route for a 400 × 200 street-level picture, rounded to 5 decimals, in the given mode", () => {
    const src = staticMapSrc({ lat: 25.418234567, lng: 86.127249999 }, "dark");
    expect(src.startsWith("/api/maps/static?")).toBe(true);
    const parsed = parseStaticMap(new URL(src, "http://localhost"));
    expect(parsed).toEqual({ center: { lat: 25.41823, lng: 86.12725 }, zoom: 16, width: 400, height: 200, mode: "dark" });
    expect(staticMapSrc({ lat: 25.4, lng: 86.1 }, "light")).toContain("mode=light");
  });
});
