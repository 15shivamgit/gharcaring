import { describe, expect, it } from "vitest";
import { CITY_ZOOM, PIN_ZOOM, hasDevanagari, pinOutcome, pinValue, searchCity, searchable, startView } from "./picker";

// P4-T03 (05 §4 "UX mitigations", ADR-006 measurements): the picker's rules.

describe("searchable", () => {
  it("needs 3 characters after trimming and keeps at most 80", () => {
    expect(searchable("  ka ")).toBeNull();
    expect(searchable(" kal ")).toBe("kal");
    expect(searchable("x".repeat(90))).toHaveLength(80);
  });
});

describe("hasDevanagari", () => {
  it("spots Hindi script, alone or mixed", () => {
    expect(hasDevanagari("काली स्थान")).toBe(true);
    expect(hasDevanagari("Kali स्थान")).toBe(true);
    expect(hasDevanagari("Kali Asthan")).toBe(false);
  });
});

describe("pinOutcome", () => {
  it("found when a suggestion was picked, not_found when only searched, else no_search", () => {
    expect(pinOutcome({ searched: true, picked: true })).toBe("found");
    expect(pinOutcome({ searched: true, picked: false })).toBe("not_found");
    expect(pinOutcome({ searched: false, picked: false })).toBe("no_search");
  });
});

describe("pinValue", () => {
  it("keeps 6 decimals, like the database column", () => {
    expect(pinValue(25.418234567)).toBe("25.418235");
    expect(pinValue(86.1)).toBe("86.1");
  });
});

describe("startView", () => {
  it("opens on the saved pin at street level, else the city's centre (Begusarai for others)", () => {
    expect(startView("patna", { lat: 25.6, lng: 85.1 })).toEqual({ centre: { lat: 25.6, lng: 85.1 }, zoom: PIN_ZOOM });
    expect(startView("patna", null)).toEqual({ centre: { lat: 25.5941, lng: 85.1376 }, zoom: CITY_ZOOM });
    expect(startView("other", null)).toEqual({ centre: { lat: 25.4182, lng: 86.1272 }, zoom: CITY_ZOOM });
    expect(startView(null, null).centre).toEqual({ lat: 25.4182, lng: 86.1272 });
  });
});

describe("searchCity", () => {
  it("is one of our cities, or null (no search)", () => {
    expect(searchCity("begusarai")).toBe("begusarai");
    expect(searchCity("other")).toBeNull();
    expect(searchCity(null)).toBeNull();
  });
});
