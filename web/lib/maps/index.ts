import { createOlaProvider } from "./ola";
import type { MapsProvider } from "./provider";

/*
 * Which maps vendor the app uses (P4-T02, 05 §4). Switching vendor means changing this file (and
 * adding the new implementation next to ola.ts); screens and routes only see MapsProvider.
 * `OLA_MAPS_API_KEY` is the server key without a domain restriction, read per call so a new key
 * needs no rebuild. No key → null: maps are off (routes answer 503, screens take typed addresses).
 */

type Env = Record<string, string | undefined>;

/** Whether maps are configured: screens skip map pictures when not (the image route would answer 503). */
export function mapsEnabled(env: Env = process.env): boolean {
  return Boolean(env.OLA_MAPS_API_KEY?.trim());
}

export function getMapsProvider(env: Env = process.env, fetchImpl: typeof fetch = fetch): MapsProvider | null {
  return mapsEnabled(env) ? createOlaProvider(env.OLA_MAPS_API_KEY!.trim(), { fetchImpl }) : null;
}
