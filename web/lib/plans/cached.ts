import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/lib/db/client";
import { listActivePlans, type ActivePlan } from "@/lib/data/plans";

/*
 * The plans customers can buy (P9-T08, 06 §18.2), cached for everyone like the catalog. Admin →
 * Plans calls expireTags(PLANS_TAG) on every save. Without a database (CI build) there are none.
 */

export const PLANS_TAG = "plans";

export async function getActivePlans(): Promise<ActivePlan[]> {
  "use cache";
  cacheLife("catalog");
  cacheTag(PLANS_TAG);
  if (!getDb()) return [];
  return listActivePlans();
}
