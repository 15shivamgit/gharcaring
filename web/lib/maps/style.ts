import type { MapMode } from "./provider";

/*
 * Ola's vector map for MapLibre (P4-T03, 05 §4). Shared by the server provider (`styleUrl`) and the
 * browser map, which adds the public, domain-restricted key to every request to Ola (style, sprite,
 * fonts, tile JSON, tiles — all on this one origin, the only one the CSP lets the map reach).
 */

export const OLA_ORIGIN = "https://api.olamaps.io";

const styleName = (mode: MapMode) => (mode === "dark" ? "default-dark-standard" : "default-light-standard");

export function olaStyleUrl(mode: MapMode): string {
  return `${OLA_ORIGIN}/tiles/vector/v1/styles/${styleName(mode)}/style.json`;
}

/** MapLibre's `transformRequest`: `api_key` on Ola's URLs, anything else untouched. */
export function olaTransformRequest(key: string) {
  return (url: string): { url: string } => {
    if (!url.startsWith(`${OLA_ORIGIN}/`)) return { url };
    const u = new URL(url);
    u.searchParams.set("api_key", key);
    return { url: u.toString() };
  };
}
