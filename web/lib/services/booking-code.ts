import "server-only";
import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/db/client";
import { formatBookingCode, istYymm, MAX_MONTHLY_SEQ } from "@/lib/bookings/code";

/**
 * Next booking code, inside the caller's transaction (03-data-model §3 booking_code_counters).
 *
 * One statement creates the month's counter row or increments it, and leaves the new value in
 * the connection's LAST_INSERT_ID(). The row stays locked until the caller commits, so
 * parallel bookings get consecutive, unique numbers (portable replacement for a sequence;
 * works the same on MariaDB). Callers wrap the transaction in `withTxRetry`.
 */
export async function nextBookingCode(tx: Tx, now: Date = new Date()): Promise<string> {
  const yymm = istYymm(now);
  await tx.execute(sql`
    INSERT INTO booking_code_counters (yymm, last_seq) VALUES (${yymm}, LAST_INSERT_ID(1))
    ON DUPLICATE KEY UPDATE last_seq = LAST_INSERT_ID(last_seq + 1)
  `);
  const [rows] = (await tx.execute(sql`SELECT LAST_INSERT_ID() AS seq`)) as unknown as [{ seq: number | string }[]];
  const seq = Number(rows[0]?.seq);
  if (!Number.isInteger(seq) || seq < 1) throw new Error("Could not allocate a booking number");
  if (seq > MAX_MONTHLY_SEQ) throw new Error(`Booking numbers for ${yymm} are used up`);
  return formatBookingCode(yymm, seq);
}
