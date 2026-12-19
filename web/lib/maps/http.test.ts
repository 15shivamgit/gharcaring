import { describe, expect, it, vi } from "vitest";
import { mapsJson, mapsUnavailable } from "./http";

const counted = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/system/counters", () => ({ countIntegrationError: counted }));

// P4-T02 (05 §4): answers of the /api/maps/* routes.

describe("maps answers", () => {
  it("are private: no-store, or kept by this browser for a while", async () => {
    const none = mapsJson({ a: 1 }, 400);
    expect(none.status).toBe(400);
    expect(none.headers.get("cache-control")).toBe("private, no-store");
    expect(await none.json()).toEqual({ a: 1 });
    expect(mapsJson({}).status).toBe(200);
    expect(mapsJson({}, 200, 300).headers.get("cache-control")).toBe("private, max-age=300");
  });

  it("503 logs only the vendor's error code and counts it for Integrations health", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const res = mapsUnavailable("autocomplete", "http_403");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "MAPS_UNAVAILABLE" });
    expect(warn).toHaveBeenCalledWith("[maps] autocomplete failed: http_403");
    expect(counted).toHaveBeenCalledWith("maps");
    mapsUnavailable("static", null); // maps off: nothing to log or count
    expect(warn).toHaveBeenCalledTimes(1);
    expect(counted).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
