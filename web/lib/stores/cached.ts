import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/lib/db/client";
import { listActiveStores } from "@/lib/data/stores";
import type { OpeningHours } from "@/lib/db/schema/stores";

/*
 * Active stores for public pages (the Contact page, P3-T15), cached like the catalog. The admin
 * store form (a Server Action) calls expireTags(STORES_TAG) so the next request reads fresh data.
 * No database (the CI build) → no stores, and the page leaves the section out.
 */

export const STORES_TAG = "stores";

export type PublicStore = {
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string | null;
  openingHours: OpeningHours;
  location: { lat: number; lng: number } | null;
};

export async function getPublicStores(): Promise<PublicStore[]> {
  "use cache";
  cacheLife("catalog");
  cacheTag(STORES_TAG);
  if (!getDb()) return [];
  return (await listActiveStores()).map((s) => ({
    id: s.id,
    name: s.name,
    city: s.city,
    address: s.address,
    phone: s.phone,
    openingHours: s.openingHours,
    location: s.lat !== null && s.lng !== null ? { lat: s.lat, lng: s.lng } : null,
  }));
}
