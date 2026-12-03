import "server-only";

/** MySQL/MariaDB errors where retrying the whole transaction is the documented fix. */
const RETRYABLE = new Set([
  1213, // ER_LOCK_DEADLOCK — InnoDB rolled this transaction back
  1205, // ER_LOCK_WAIT_TIMEOUT
]);

function errno(error: unknown): number | undefined {
  let e: unknown = error;
  // Drizzle wraps driver errors; the mysql2 error sits in `cause`.
  for (let i = 0; i < 3 && e && typeof e === "object"; i++) {
    const n = (e as { errno?: unknown }).errno;
    if (typeof n === "number") return n;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

export function isRetryableDbError(error: unknown): boolean {
  const n = errno(error);
  return n !== undefined && RETRYABLE.has(n);
}

/**
 * Runs `work` (one whole transaction) again when the database aborted it for a deadlock or lock
 * timeout. Only wrap work that is safe to repeat from the start (no side effects outside the DB).
 */
export async function withTxRetry<T>(work: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= attempts || !isRetryableDbError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.random() * 30));
    }
  }
}
