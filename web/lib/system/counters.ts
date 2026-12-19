import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { integrationCounters } from "@/lib/db/schema";
import { todayIST } from "@/lib/utils/dates";

/*
 * Per-day error counts for Integrations health (AC-T16, 09 §6.8), e.g. `maps` = Ola calls that
 * failed. Best effort: never throws, never delays the answer it is counting for.
 */

export type CounterName = "maps";

export async function countIntegrationError(name: CounterName, now: Date = new Date()): Promise<void> {
  try {
    const db = getDb();
    if (!db) return;
    await db
      .insert(integrationCounters)
      .values({ day: todayIST(now), name, count: 1 })
      .onDuplicateKeyUpdate({ set: { count: sql`${integrationCounters.count} + 1` } });
  } catch {
    console.warn(`[counters] couldn't count a ${name} error`);
  }
}
