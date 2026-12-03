import "server-only";
import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { getDb } from "@/lib/db/client";
import { listActiveCategories } from "@/lib/data/catalog";
import { SEED_CATEGORIES } from "@/db/seed/catalog";
import { catalogFromSeed, toPublicService, type PublicService } from "./model";

/*
 * The public service catalog, cached for everyone (P2-T04). The `catalog` cache profile
 * (next.config.ts) re-reads the database at most once an hour; admin edits (P2-T11) call
 * revalidateCatalog() so changes show right away.
 */

export const CATALOG_TAG = "catalog";

export async function getCatalog(): Promise<PublicService[]> {
  "use cache";
  cacheLife("catalog");
  cacheTag(CATALOG_TAG);
  if (!getDb()) {
    if (process.env.NODE_ENV === "production" && process.env.CI !== "true") {
      console.warn("[catalog] DATABASE_URL is not set — serving the built-in seed catalog");
    }
    return catalogFromSeed(SEED_CATEGORIES);
  }
  return (await listActiveCategories()).map(toPublicService);
}

export async function getCatalogService(slug: string): Promise<PublicService | null> {
  return (await getCatalog()).find((s) => s.slug === slug) ?? null;
}

/** Call from a Server Action / Route Handler after a catalog write. */
export function revalidateCatalog(): void {
  revalidateTag(CATALOG_TAG, "max");
}
