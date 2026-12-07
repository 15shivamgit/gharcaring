import { describe, expect, it } from "vitest";
import { etaBand, firstName, normalizeBookingCode, publicEta, TRACK_MAX_FAILURES, TRACK_WINDOW_MS } from "./public";

// P6-T11 (FR-C-27): what the public track page may show, and how.

const HOME = { lat: 25.31, lng: 86.14 };
const KM = 1 / 111.045; // ≈ 1 km of latitude
const NOW = new Date("2026-12-08T07:00:00Z");

describe("normalizeBookingCode", () => {
  it("trims and upper-cases a booking ID; anything else is not one", () => {
    expect(normalizeBookingCode(" gc2612-00042 ")).toBe("GC2612-00042");
    expect(normalizeBookingCode("GC2612-0042")).toBeNull();
    expect(normalizeBookingCode("2612-00042")).toBeNull();
    expect(normalizeBookingCode("")).toBeNull();
  });
});

describe("firstName", () => {
  it("only the first word", () => {
    expect(firstName("Raju Kumar Sharma")).toBe("Raju");
    expect(firstName("  राजू  शर्मा ")).toBe("राजू");
    expect(firstName("A".repeat(60))).toHaveLength(40);
  });
  it("none without a name", () => {
    expect(firstName(null)).toBeNull();
    expect(firstName("   ")).toBeNull();
  });
});

describe("etaBand", () => {
  it("under 5 min, five-minute bands, over an hour", () => {
    expect(etaBand(1)).toEqual({ kind: "soon" });
    expect(etaBand(5)).toEqual({ kind: "soon" });
    expect(etaBand(6)).toEqual({ kind: "band", from: 5, to: 10 });
    expect(etaBand(17)).toEqual({ kind: "band", from: 15, to: 20 });
    expect(etaBand(20)).toEqual({ kind: "band", from: 15, to: 20 });
    expect(etaBand(21)).toEqual({ kind: "band", from: 20, to: 25 });
    expect(etaBand(60)).toEqual({ kind: "band", from: 55, to: 60 });
    expect(etaBand(61)).toEqual({ kind: "long" });
  });
});

describe("publicEta", () => {
  const base = { status: "on_the_way" as const, home: HOME, position: { lat: HOME.lat - 3 * KM, lng: HOME.lng }, positionAt: new Date(NOW.getTime() - 30_000), now: NOW };

  it("on the way with a fresh point: a band from the straight line (3 km × 1.4 at 18 km/h ≈ 14 min)", () => {
    expect(publicEta(base)).toEqual({ kind: "band", from: 10, to: 15 });
  });

  it("nothing in any other status, without a home pin or a point, or once the point is 5+ min old", () => {
    expect(publicEta({ ...base, status: "arrived" })).toBeNull();
    expect(publicEta({ ...base, status: "assigned" })).toBeNull();
    expect(publicEta({ ...base, home: null })).toBeNull();
    expect(publicEta({ ...base, position: null })).toBeNull();
    expect(publicEta({ ...base, positionAt: null })).toBeNull();
    expect(publicEta({ ...base, positionAt: new Date(NOW.getTime() - 5 * 60_000 - 1) })).toBeNull();
    expect(publicEta({ ...base, positionAt: new Date(NOW.getTime() - 5 * 60_000) })).not.toBeNull();
  });
});

it("the limit: 5 wrong tries per 15 minutes", () => {
  expect(TRACK_MAX_FAILURES).toBe(5);
  expect(TRACK_WINDOW_MS).toBe(15 * 60_000);
});
