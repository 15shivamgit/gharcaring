import { createOlaProvider } from "./ola";
import type { MapsProvider } from "./provider";

/*
 * Which maps vendor the app uses (P4-T02, 05 §4). Switching vendor means changing this file (and
 * adding the new implementation next to ola.ts); screens and routes only see MapsProvider.
 * `OLA_MAPS_API_KEY` is the server key without a domain restriction, read per call so a new key
 * needs no rebuild. No key → null: maps are off (routes answer 503, screens take typed addresses).
 */

type Env = Record<string, string | undefined>;

export function getMapsProvider(env: Env = process.env, fetchImpl: typeof fetch = fetch): MapsProvider | null {
  const key = env.OLA_MAPS_API_KEY?.trim();
  return key ? createOlaProvider(key, { fetchImpl }) : null;
}
