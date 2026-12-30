import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/lib/db/client";
import { listActivePincodes } from "@/lib/data/pincodes";

/*
 * The PINs we serve, for the public "Do we serve my area?" check (P4-T05, FR-A-12), cached like
 * the catalog. Staff changes at /admin/areas call expireTags(SERVICE_PINCODES_TAG). No database
 * (the CI build) → none served.
 */

export const SERVICE_PINCODES_TAG = "service-pincodes";

async function servedPincodes(): Promise<Record<string, string>> {
  "use cache";
  cacheLife("catalog");
  cacheTag(SERVICE_PINCODES_TAG);
  if (!getDb()) return {};
  return Object.fromEntries((await listActivePincodes()).map((p) => [p.pincode, p.city]));
}

/** The city we serve this PIN in, or null. */
export async function servedCity(pincode: string): Promise<string | null> {
  return (await servedPincodes())[pincode] ?? null;
}
