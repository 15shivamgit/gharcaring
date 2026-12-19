import { describe, expect, it, vi } from "vitest";
import { placeAt, searchPlaces } from "./client";

// P4-T03: the picker's calls to /api/maps/*.

const json = (body: unknown, status = 200) => Response.json(body, { status });
const asFetch = (fn: (url: string, init?: RequestInit) => Promise<Response>) => vi.fn(fn) as unknown as typeof fetch;

describe("searchPlaces", () => {
  it("asks our route for the city + text and returns the suggestions", async () => {
    const s = { id: "1", title: "Kali Asthan", subtitle: "Begusarai", lat: 25.41, lng: 86.13, distanceM: 120 };
    const fetchImpl = asFetch(async () => json({ suggestions: [s] }));
    expect(await searchPlaces("begusarai", "kali asthan", { fetchImpl })).toEqual({ ok: true, suggestions: [s] });
    expect(vi.mocked(fetchImpl).mock.calls[0]![0]).toBe("/api/maps/autocomplete?city=begusarai&q=kali+asthan");
    expect(await searchPlaces("begusarai", "x", { fetchImpl: asFetch(async () => json({})) })).toEqual({ ok: true, suggestions: [] });
  });

  it("is unavailable on 503 / 429 / offline, and aborted when a newer search took over", async () => {
    expect(await searchPlaces("patna", "pmch", { fetchImpl: asFetch(async () => json({ error: "MAPS_UNAVAILABLE" }, 503)) })).toEqual({ ok: false, error: "unavailable" });
    expect(await searchPlaces("patna", "pmch", { fetchImpl: asFetch(async () => Promise.reject(new TypeError("offline"))) })).toEqual({ ok: false, error: "unavailable" });
    const controller = new AbortController();
    controller.abort();
    const aborted = asFetch(async () => Promise.reject(new DOMException("aborted", "AbortError")));
    expect(await searchPlaces("patna", "pmch", { signal: controller.signal, fetchImpl: aborted })).toEqual({ ok: false, error: "aborted" });
  });

  it("uses the global fetch by default", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ suggestions: [] }));
    expect(await searchPlaces("patna", "pmch")).toEqual({ ok: true, suggestions: [] });
    spy.mockRestore();
  });
});

describe("placeAt", () => {
  it("returns the place, or null when nothing is there / maps are off / offline", async () => {
    const place = { area: "Vishnupur", locality: "Begusarai", district: "Begusarai", pincode: "851101" };
    const fetchImpl = asFetch(async () => json({ place }));
    expect(await placeAt({ lat: 25.4182, lng: 86.1272 }, { fetchImpl })).toEqual(place);
    expect(vi.mocked(fetchImpl).mock.calls[0]![0]).toBe("/api/maps/reverse?lat=25.4182&lng=86.1272");
    expect(await placeAt({ lat: 25.4, lng: 86.1 }, { fetchImpl: asFetch(async () => json({ place: null })) })).toBeNull();
    expect(await placeAt({ lat: 25.4, lng: 86.1 }, { fetchImpl: asFetch(async () => json({})) })).toBeNull();
    expect(await placeAt({ lat: 25.4, lng: 86.1 }, { fetchImpl: asFetch(async () => json({}, 503)) })).toBeNull();
    expect(await placeAt({ lat: 25.4, lng: 86.1 }, { fetchImpl: asFetch(async () => Promise.reject(new TypeError("offline"))) })).toBeNull();
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ place }));
    expect(await placeAt({ lat: 25.4, lng: 86.1 })).toEqual(place);
    spy.mockRestore();
  });
});
