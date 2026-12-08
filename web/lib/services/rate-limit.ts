import "server-only";
import { eq, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { rateLimit } from "@/lib/db/schema";

/*
 * Fixed-window counters in MySQL (`rate_limit`), so a restart or a second Node process doesn't
 * reset them. Used by public "Track booking" (P6-T11) and the public lead forms (AC-T23).
 */

/**
 * Counts one try against `key` in a window of `windowMs` (from its first try) and returns this
 * try's number. Atomic, and each try reads its own number (the connection's LAST_INSERT_ID, as in
 * lib/services/booking-code.ts), so parallel tries get 1, 2, 3… and exactly N get through.
 */
export async function countTry(key: string, { now, windowMs }: { now: number; windowMs: number }): Promise<number> {
  const windowStart = now - windowMs;
  return requireDb().transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO ${rateLimit} (id, \`key\`, count, last_request) VALUES (${uuidv7()}, ${key}, LAST_INSERT_ID(1), ${now})
      ON DUPLICATE KEY UPDATE
        count = LAST_INSERT_ID(IF(last_request <= ${windowStart}, 1, count + 1)),
        last_request = IF(last_request <= ${windowStart}, ${now}, last_request)`);
    const [rows] = (await tx.execute(sql`SELECT LAST_INSERT_ID() AS n`)) as unknown as [{ n: number | string }[]];
    return Number(rows[0]?.n);
  });
}

/** Gives one try back (e.g. a right answer, when only wrong ones should count). */
export async function giveBackTry(key: string): Promise<void> {
  await requireDb()
    .update(rateLimit)
    .set({ count: sql`GREATEST(${rateLimit.count} - 1, 0)` })
    .where(eq(rateLimit.key, key));
}
