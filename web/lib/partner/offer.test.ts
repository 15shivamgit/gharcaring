import { describe, expect, it } from "vitest";
import { announceSeconds, offerDistance, secondsLeft } from "./offer";

describe("offerDistance", () => {
  it("shows metres to the nearest 50 under 1 km, never 0", () => {
    expect(offerDistance(0, "en")).toEqual({ unit: "m", value: "50" });
    expect(offerDistance(812, "en")).toEqual({ unit: "m", value: "800" });
    expect(offerDistance(826, "en")).toEqual({ unit: "m", value: "850" });
    expect(offerDistance(949, "en")).toEqual({ unit: "m", value: "950" });
  });

  it("shows km with at most one decimal from 950 m", () => {
    expect(offerDistance(950, "en")).toEqual({ unit: "km", value: "1" });
    expect(offerDistance(2_140, "en")).toEqual({ unit: "km", value: "2.1" });
    expect(offerDistance(9_960, "hi")).toEqual({ unit: "km", value: "10" });
  });
});

describe("secondsLeft", () => {
  it("rounds up and stops at 0", () => {
    expect(secondsLeft(90_000, 0)).toBe(90);
    expect(secondsLeft(90_000, 1)).toBe(90);
    expect(secondsLeft(90_000, 89_001)).toBe(1);
    expect(secondsLeft(90_000, 90_000)).toBe(0);
    expect(secondsLeft(90_000, 95_000)).toBe(0);
  });
});

describe("announceSeconds", () => {
  it("every 15 s and the last 10", () => {
    expect([90, 75, 60, 45, 30, 15].every(announceSeconds)).toBe(true);
    expect([89, 74, 31, 11, 0].some(announceSeconds)).toBe(false);
    expect([10, 9, 5, 1].every(announceSeconds)).toBe(true);
  });
});
