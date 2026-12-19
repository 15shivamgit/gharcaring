import { describe, expect, it } from "vitest";
import { OLA_ORIGIN, olaStyleUrl, olaTransformRequest } from "./style";

// P4-T03 (05 §4): Ola's vector style for MapLibre and the browser key on its requests.

describe("olaStyleUrl", () => {
  it("names the light and dark styles, without a key", () => {
    expect(olaStyleUrl("light")).toBe("https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json");
    expect(olaStyleUrl("dark")).toBe("https://api.olamaps.io/tiles/vector/v1/styles/default-dark-standard/style.json");
  });
});

describe("olaTransformRequest", () => {
  const transform = olaTransformRequest("pubkey");

  it("adds the key to Ola's style, sprite, fonts and tiles, keeping their own query", () => {
    expect(transform(olaStyleUrl("light")).url).toBe(`${olaStyleUrl("light")}?api_key=pubkey`);
    expect(transform(`${OLA_ORIGIN}/tiles/vector/v1/data/planet/14/1/2.pbf?v=3`).url).toBe(`${OLA_ORIGIN}/tiles/vector/v1/data/planet/14/1/2.pbf?v=3&api_key=pubkey`);
    // A key already there is replaced, not doubled.
    expect(transform(`${OLA_ORIGIN}/x?api_key=old`).url).toBe(`${OLA_ORIGIN}/x?api_key=pubkey`);
  });

  it("never sends the key anywhere else", () => {
    for (const url of ["https://api.olamaps.io.evil.test/x", "https://example.com/tiles/1.pbf", "/maplibre/worker.js"]) {
      expect(transform(url).url).toBe(url);
    }
  });
});
