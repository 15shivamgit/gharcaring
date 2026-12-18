import { describe, expect, it } from "vitest";
import { parseAutocomplete, parsePoint, parseStaticMap } from "./requests";

// P4-T02 (05 §4): what the /api/maps/* routes accept.

const url = (query: string) => new URL(`http://localhost/api/maps/x?${query}`);

describe("parseAutocomplete", () => {
  it("needs a known city and 3–80 characters after trimming", () => {
    expect(parseAutocomplete(url("city=begusarai&q=%20%20kali%20"))).toEqual({ city: "begusarai", q: "kali" });
    expect(parseAutocomplete(url("city=begusarai&q=ab%20"))).toBeNull();
    expect(parseAutocomplete(url(`city=begusarai&q=${"x".repeat(81)}`))).toBeNull();
    expect(parseAutocomplete(url("city=delhi&q=kali"))).toBeNull();
    expect(parseAutocomplete(url("q=kali"))).toBeNull();
    // A repeated name keeps its first value.
    expect(parseAutocomplete(url("city=patna&city=delhi&q=gandhi"))).toEqual({ city: "patna", q: "gandhi" });
  });
});

describe("parsePoint", () => {
  it("reads numbers inside India, rounded to 5 decimals", () => {
    expect(parsePoint(url("lat=25.4182349&lng=86.127256"))).toEqual({ lat: 25.41823, lng: 86.12726 });
    expect(parsePoint(url("lat=51.5&lng=-0.12"))).toBeNull();
    expect(parsePoint(url("lat=abc&lng=86"))).toBeNull();
    expect(parsePoint(url("lat=Infinity&lng=86"))).toBeNull();
    expect(parsePoint(url("lat=25.4"))).toBeNull();
  });
});

describe("parseStaticMap", () => {
  it("has defaults and limits for zoom, size and mode", () => {
    expect(parseStaticMap(url("lat=25.4182&lng=86.1272"))).toEqual({ center: { lat: 25.4182, lng: 86.1272 }, zoom: 16, width: 400, height: 240, mode: "light" });
    expect(parseStaticMap(url("lat=25.4182&lng=86.1272&zoom=18&w=640&h=80&mode=dark"))).toMatchObject({ zoom: 18, width: 640, height: 80, mode: "dark" });
    for (const bad of ["zoom=11", "zoom=19", "zoom=15.5", "w=79", "h=641", "mode=sepia"]) expect(parseStaticMap(url(`lat=25.4182&lng=86.1272&${bad}`))).toBeNull();
    expect(parseStaticMap(url("lat=0&lng=0"))).toBeNull();
  });
});
