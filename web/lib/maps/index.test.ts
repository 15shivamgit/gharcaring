import { describe, expect, it, vi } from "vitest";
import { getMapsProvider, mapsEnabled } from "./index";

// P4-T02 (05 §4): the one place that picks the vendor.

describe("getMapsProvider", () => {
  it("is off without OLA_MAPS_API_KEY", () => {
    expect(getMapsProvider({})).toBeNull();
    expect(getMapsProvider({ OLA_MAPS_API_KEY: "   " })).toBeNull();
    // The browser key alone is not enough: it is limited to our domains.
    expect(getMapsProvider({ NEXT_PUBLIC_OLA_MAPS_API_KEY: "k" })).toBeNull();
  });

  it("is Ola with the trimmed server key, through the given fetch", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ predictions: [] }));
    const provider = getMapsProvider({ OLA_MAPS_API_KEY: " key123 " }, fetchImpl as unknown as typeof fetch)!;
    expect(provider.styleUrl("light")).toContain("api.olamaps.io");
    await provider.autocomplete("kali", { lat: 25.4, lng: 86.1 });
    expect(new URL(String((fetchImpl.mock.calls[0] as unknown[])[0])).searchParams.get("api_key")).toBe("key123");
  });

  it("reads process.env by default", () => {
    vi.stubEnv("OLA_MAPS_API_KEY", "");
    expect(getMapsProvider()).toBeNull();
    expect(mapsEnabled()).toBe(false);
    vi.stubEnv("OLA_MAPS_API_KEY", "abc");
    expect(getMapsProvider()).not.toBeNull();
    expect(mapsEnabled()).toBe(true);
    vi.unstubAllEnvs();
  });
});
