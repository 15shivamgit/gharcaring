import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MapsProvider } from "./provider";

// P4-T02 (05 §4): server caches in front of the vendor — what is asked, and how long it is kept.

const cache = vi.hoisted(() => ({ cacheLife: vi.fn() }));
const maps = vi.hoisted(() => ({ provider: null as Partial<MapsProvider> | null }));
vi.mock("next/cache", () => cache);
vi.mock("./index", () => ({ getMapsProvider: () => maps.provider }));
const { placeAt, searchPlaces } = await import("./cached");

const BEGUSARAI = { lat: 25.4182, lng: 86.1272 };

beforeEach(() => {
  vi.clearAllMocks();
  maps.provider = null;
});

describe("searchPlaces", () => {
  it("asks with the normalised query near the city centre and keeps it a day, filtered", async () => {
    const autocomplete = vi.fn(async () => ({
      ok: true as const,
      value: [
        { id: "far", title: "Far", subtitle: "", lat: 25.6, lng: 86.1272 },
        { id: "near", title: "Near", subtitle: "", lat: 25.4183, lng: 86.1272 },
      ],
    }));
    maps.provider = { autocomplete };
    expect(await searchPlaces("begusarai", "  Kali   Asthan ")).toEqual({ ok: true, value: [expect.objectContaining({ id: "near", distanceM: 11 })] });
    expect(autocomplete).toHaveBeenCalledWith("kali asthan", BEGUSARAI);
    expect(cache.cacheLife).toHaveBeenCalledWith("mapsSearch");
  });

  it("keeps a failure a minute only; maps off → null", async () => {
    maps.provider = { autocomplete: vi.fn(async () => ({ ok: false as const, error: "timeout" as const })) };
    expect(await searchPlaces("patna", "gandhi")).toEqual({ ok: false, error: "timeout" });
    expect(cache.cacheLife).toHaveBeenLastCalledWith("seconds");
    maps.provider = null;
    expect(await searchPlaces("patna", "gandhi")).toBeNull();
    expect(cache.cacheLife).toHaveBeenLastCalledWith("seconds");
  });
});

describe("placeAt", () => {
  it("asks for the rounded point and keeps it 30 days; failures a minute; off → null", async () => {
    const area = { area: "Vishnupur", locality: "Begusarai", district: "Begusarai", pincode: "851101" };
    const reverseGeocode = vi.fn(async () => ({ ok: true as const, value: area }));
    maps.provider = { reverseGeocode };
    expect(await placeAt(25.4182349, 86.127256)).toEqual({ ok: true, value: area });
    expect(reverseGeocode).toHaveBeenCalledWith({ lat: 25.41823, lng: 86.12726 });
    expect(cache.cacheLife).toHaveBeenLastCalledWith("mapsPlaces");

    maps.provider = { reverseGeocode: vi.fn(async () => ({ ok: false as const, error: "http_500" as const })) };
    expect(await placeAt(25.4, 86.1)).toEqual({ ok: false, error: "http_500" });
    expect(cache.cacheLife).toHaveBeenLastCalledWith("seconds");

    maps.provider = null;
    expect(await placeAt(25.4, 86.1)).toBeNull();
    expect(cache.cacheLife).toHaveBeenLastCalledWith("seconds");
  });
});
