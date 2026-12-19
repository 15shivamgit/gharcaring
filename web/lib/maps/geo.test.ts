import { describe, expect, it } from "vitest";
import { decodePolyline, inIndia, MAX_SUGGESTIONS, nearCity, normaliseQuery, round5 } from "./geo";

// P4-T02 (05 §4): pure helpers of the maps layer.

const BEGUSARAI = { lat: 25.4182, lng: 86.1272 };
const at = (id: string, lat: number, lng: number) => ({ id, title: id, subtitle: "", lat, lng });

describe("decodePolyline", () => {
  it("decodes Google's reference example and Ola's precision-5 answers", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ]);
    expect(decodePolyline("}wdzC}`vlOVcBzAX")).toEqual([
      { lat: 25.42479, lng: 86.13407 },
      { lat: 25.42467, lng: 86.13457 },
      { lat: 25.42421, lng: 86.13444 },
    ]);
  });

  it("stops at the last whole point of a cut-off string, and reads other precisions", () => {
    expect(decodePolyline("_p~iF~ps|U_ulL")).toEqual([{ lat: 38.5, lng: -120.2 }]);
    expect(decodePolyline("_p~iF~ps|U_")).toEqual([{ lat: 38.5, lng: -120.2 }]);
    expect(decodePolyline("")).toEqual([]);
    expect(decodePolyline("_p~iF~ps|U", 6)).toEqual([{ lat: 3.85, lng: -12.02 }]);
  });
});

describe("points", () => {
  it("inIndia keeps to India's box", () => {
    expect(inIndia(BEGUSARAI)).toBe(true);
    expect(inIndia({ lat: 5.9, lng: 86 })).toBe(false);
    expect(inIndia({ lat: 37.1, lng: 86 })).toBe(false);
    expect(inIndia({ lat: 25, lng: 67.9 })).toBe(false);
    expect(inIndia({ lat: 25, lng: 98.1 })).toBe(false);
  });

  it("round5 keeps five decimals", () => {
    expect(round5(25.4182349)).toBe(25.41823);
    expect(round5(86.127256)).toBe(86.12726);
  });

  it("normaliseQuery trims, folds spaces and lowers the case", () => {
    expect(normaliseQuery("  Kali   ASTHAN \n")).toBe("kali asthan");
    expect(normaliseQuery("काली  स्थान")).toBe("काली स्थान");
  });
});

describe("nearCity", () => {
  it("drops places over 15 km away and repeats, sorts nearest first, keeps 5", () => {
    const list = [
      at("far", 25.5664, 86.1272), // ~16.5 km north
      at("b", 25.43, 86.1272), // ~1.3 km
      at("a", 25.4182, 86.128), // ~80 m
      at("b", 25.43, 86.1272),
      at("c", 25.44, 86.1272),
      at("d", 25.45, 86.1272),
      at("e", 25.46, 86.1272),
      at("f", 25.47, 86.1272),
    ];
    const near = nearCity(list, BEGUSARAI);
    expect(near.map((s) => s.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(near).toHaveLength(MAX_SUGGESTIONS);
    expect(near[0]!.distanceM).toBe(80);
    expect(nearCity([at("edge", 25.553, 86.1272)], BEGUSARAI)).toEqual([expect.objectContaining({ id: "edge", distanceM: 14989 })]);
  });
});

describe("circleRing", () => {
  it("draws a closed ring whose points sit on the radius", async () => {
    const { circleRing } = await import("./geo");
    const { distanceKm } = await import("@/lib/utils/geo");
    const ring = circleRing(BEGUSARAI, 15, 16);
    expect(ring).toHaveLength(17);
    expect(ring[0]).toEqual(ring[16]);
    for (const [lng, lat] of ring) expect(distanceKm(BEGUSARAI, { lat, lng })).toBeCloseTo(15, 3);
    expect(circleRing(BEGUSARAI, 1)).toHaveLength(65);
  });
});
