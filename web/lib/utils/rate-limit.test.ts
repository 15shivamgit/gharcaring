import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("lets `limit` tries through per window, then again after it", () => {
    const allow = createRateLimiter({ limit: 2, windowMs: 1000 });
    expect([allow("a", 0), allow("a", 10), allow("a", 20), allow("b", 20)]).toEqual([true, true, false, true]);
    expect(allow("a", 1000)).toBe(true);
  });

  it("drops ended windows when full, and refuses new keys rather than forgetting counts", () => {
    const allow = createRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 2 });
    expect(allow("a", 0)).toBe(true);
    expect(allow("b", 0)).toBe(true);
    expect(allow("c", 10)).toBe(false); // full of live keys
    expect(allow("a", 10)).toBe(false); // a's count survived the flood
    expect(allow("c", 1000)).toBe(true); // a and b ended → room again
  });
});
