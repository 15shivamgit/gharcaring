import { describe, expect, it } from "vitest";
import { easeOut, GLIDE_MS, glideAt, turnTo } from "./glide";

const A = { lat: 25.4, lng: 86.1 };
const B = { lat: 25.5, lng: 86.3 };

describe("glideAt", () => {
  it("starts at the old point, ends at the new one, and moves most of the way early", () => {
    expect(glideAt(A, B, 0)).toEqual(A);
    expect(glideAt(A, B, GLIDE_MS)).toEqual(B);
    expect(glideAt(A, B, GLIDE_MS * 5)).toEqual(B); // a late frame never overshoots
    const half = glideAt(A, B, GLIDE_MS / 2);
    expect(half.lat).toBeCloseTo(25.4 + 0.1 * 0.875, 10);
    expect(half.lng).toBeCloseTo(86.1 + 0.2 * 0.875, 10);
  });

  it("a zero-length glide jumps", () => {
    expect(glideAt(A, B, 0, 0)).toEqual(B);
  });
});

describe("easeOut", () => {
  it("is clamped to 0…1", () => {
    expect(easeOut(-1)).toBe(0);
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(2)).toBe(1);
  });
});

describe("turnTo", () => {
  it("turns the shorter way round", () => {
    expect(turnTo(0, 90)).toBe(90);
    expect(turnTo(350, 10)).toBe(370);
    expect(turnTo(10, 350)).toBe(-10);
    expect(turnTo(370, 0)).toBe(360);
    expect(turnTo(-10, 180)).toBe(-180);
    expect(turnTo(720, 720)).toBe(720);
  });
});
